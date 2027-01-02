package com.viostreaming.app;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/**
 * Android 12–15 compliant foreground service for live DM call screen sharing.
 * Uses MediaProjection + VirtualDisplay + ImageReader only after explicit user consent
 * from MediaProjectionManager.createScreenCaptureIntent().
 */
public class ScreenShareService extends Service {
    public static final String ACTION_START = "com.viostreaming.app.action.SCREEN_SHARE_START";
    public static final String ACTION_STOP = "com.viostreaming.app.action.SCREEN_SHARE_STOP";

    public static final String EXTRA_RESULT_CODE = "resultCode";
    public static final String EXTRA_RESULT_DATA = "resultData";
    public static final String EXTRA_MAX_WIDTH = "maxWidth";
    public static final String EXTRA_MAX_HEIGHT = "maxHeight";
    public static final String EXTRA_FPS = "fps";
    public static final String EXTRA_QUALITY = "quality";

    private static final String CHANNEL_ID = "vio_screen_share";
    private static final int NOTIFICATION_ID = 4901;

    public interface FrameListener {
        void onFrame(String dataUrl, int width, int height, long timestampMs);
        void onStarted(int width, int height);
        void onStopped(String reason);
        void onError(String message);
    }

    private static volatile FrameListener activeListener;
    private static volatile boolean running = false;

    private MediaProjection mediaProjection;
    private MediaProjection.Callback projectionCallback;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread captureThread;
    private Handler captureHandler;

    private int captureWidth = 720;
    private int captureHeight = 1280;
    private int densityDpi = DisplayMetrics.DENSITY_DEFAULT;
    private long minFrameIntervalMs = 125L;
    private int jpegQuality = 60;
    private long lastFrameSentMs = 0L;
    private boolean stopping = false;

    public static void setListener(@Nullable FrameListener listener) {
        activeListener = listener;
    }

    public static boolean isRunning() {
        return running;
    }

    public static void requestStop(Context context) {
        if (context == null) return;
        try {
            Intent stopIntent = new Intent(context, ScreenShareService.class);
            stopIntent.setAction(ACTION_STOP);
            context.startService(stopIntent);
        } catch (Exception ignored) {
            // Service may already be stopped
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            stopCapture("user_stopped");
            stopSelf();
            return START_NOT_STICKY;
        }

        if (!ACTION_START.equals(intent.getAction())) {
            return START_NOT_STICKY;
        }

        stopping = false;
        int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
        Intent resultData = getParcelableIntentExtra(intent, EXTRA_RESULT_DATA);
        int maxWidth = Math.max(240, Math.min(1280, intent.getIntExtra(EXTRA_MAX_WIDTH, 720)));
        int maxHeight = Math.max(240, Math.min(1280, intent.getIntExtra(EXTRA_MAX_HEIGHT, 1280)));
        int fps = Math.max(4, Math.min(15, intent.getIntExtra(EXTRA_FPS, 8)));
        jpegQuality = Math.max(30, Math.min(85, intent.getIntExtra(EXTRA_QUALITY, 60)));
        minFrameIntervalMs = 1000L / fps;

        if (resultCode != Activity.RESULT_OK || resultData == null) {
            notifyError("Screen capture permission was not granted.");
            stopSelf();
            return START_NOT_STICKY;
        }

        // Android 14+ requires startForeground with mediaProjection type BEFORE getMediaProjection().
        try {
            Notification notification = buildNotification();
            int fgsType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                : 0;
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgsType);
        } catch (Exception e) {
            notifyError("Foreground service failed to start for screen sharing.");
            stopSelf();
            return START_NOT_STICKY;
        }

        startCapture(resultCode, resultData, maxWidth, maxHeight);
        return START_NOT_STICKY;
    }

    private void startCapture(int resultCode, Intent resultData, int maxWidth, int maxHeight) {
        releaseCaptureResources();
        try {
            MediaProjectionManager manager =
                (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (manager == null) {
                notifyError("MediaProjectionManager is unavailable on this device.");
                stopSelf();
                return;
            }

            mediaProjection = manager.getMediaProjection(resultCode, resultData);
            if (mediaProjection == null) {
                notifyError("Could not acquire MediaProjection session.");
                stopSelf();
                return;
            }

            captureThread = new HandlerThread("VioScreenShareCapture");
            captureThread.start();
            captureHandler = new Handler(captureThread.getLooper());

            projectionCallback = new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    if (!stopping) {
                        stopCapture("system_revoked");
                        stopSelf();
                    }
                }
            };
            mediaProjection.registerCallback(projectionCallback, captureHandler);

            computeScaledDimensions(maxWidth, maxHeight);

            imageReader = ImageReader.newInstance(
                captureWidth,
                captureHeight,
                PixelFormat.RGBA_8888,
                2
            );
            imageReader.setOnImageAvailableListener(this::handleImageAvailable, captureHandler);

            virtualDisplay = mediaProjection.createVirtualDisplay(
                "VioDmScreenShare",
                captureWidth,
                captureHeight,
                densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                null,
                captureHandler
            );

            running = true;
            FrameListener listener = activeListener;
            if (listener != null) {
                listener.onStarted(captureWidth, captureHeight);
            }
        } catch (SecurityException se) {
            notifyError("Android denied screen capture permission.");
            stopCapture("security_error");
            stopSelf();
        } catch (Exception e) {
            notifyError("Failed to start screen capture: " + e.getMessage());
            stopCapture("start_failed");
            stopSelf();
        }
    }

    private void computeScaledDimensions(int maxWidth, int maxHeight) {
        DisplayMetrics metrics = new DisplayMetrics();
        WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        if (wm != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.graphics.Rect bounds = wm.getCurrentWindowMetrics().getBounds();
                metrics.widthPixels = bounds.width();
                metrics.heightPixels = bounds.height();
                metrics.densityDpi = getResources().getDisplayMetrics().densityDpi;
            } else {
                //noinspection deprecation
                wm.getDefaultDisplay().getRealMetrics(metrics);
            }
        } else {
            metrics = getResources().getDisplayMetrics();
        }

        int srcW = Math.max(2, metrics.widthPixels);
        int srcH = Math.max(2, metrics.heightPixels);
        densityDpi = Math.max(DisplayMetrics.DENSITY_LOW, metrics.densityDpi);

        float scale = Math.min(1f, Math.min((float) maxWidth / srcW, (float) maxHeight / srcH));
        // Keep even dimensions for broad video encoder compatibility.
        captureWidth = Math.max(2, (Math.round(srcW * scale) / 2) * 2);
        captureHeight = Math.max(2, (Math.round(srcH * scale) / 2) * 2);
    }

    private void handleImageAvailable(ImageReader reader) {
        if (stopping) return;
        Image image = null;
        Bitmap rawBitmap = null;
        Bitmap croppedBitmap = null;
        try {
            image = reader.acquireLatestImage();
            if (image == null) return;

            long now = System.currentTimeMillis();
            if (now - lastFrameSentMs < minFrameIntervalMs) {
                return;
            }
            FrameListener listener = activeListener;
            if (listener == null) {
                return;
            }

            Image.Plane[] planes = image.getPlanes();
            if (planes == null || planes.length == 0) return;
            ByteBuffer buffer = planes[0].getBuffer();
            int pixelStride = planes[0].getPixelStride();
            int rowStride = planes[0].getRowStride();
            int rowPadding = rowStride - pixelStride * image.getWidth();
            int bitmapWidth = image.getWidth() + (pixelStride > 0 ? rowPadding / pixelStride : 0);

            rawBitmap = Bitmap.createBitmap(
                Math.max(image.getWidth(), bitmapWidth),
                image.getHeight(),
                Bitmap.Config.ARGB_8888
            );
            rawBitmap.copyPixelsFromBuffer(buffer);

            Bitmap output = rawBitmap;
            if (rawBitmap.getWidth() != image.getWidth()) {
                croppedBitmap = Bitmap.createBitmap(rawBitmap, 0, 0, image.getWidth(), image.getHeight());
                output = croppedBitmap;
            }

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            output.compress(Bitmap.CompressFormat.JPEG, jpegQuality, baos);
            String base64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            lastFrameSentMs = now;
            listener.onFrame("data:image/jpeg;base64," + base64, image.getWidth(), image.getHeight(), now);
        } catch (Exception ignored) {
            // Skip malformed frame without crashing the active call
        } finally {
            if (croppedBitmap != null && !croppedBitmap.isRecycled()) {
                croppedBitmap.recycle();
            }
            if (rawBitmap != null && !rawBitmap.isRecycled()) {
                rawBitmap.recycle();
            }
            if (image != null) {
                try {
                    image.close();
                } catch (Exception ignored) {
                    // ignore
                }
            }
        }
    }

    private void stopCapture(String reason) {
        if (stopping) return;
        stopping = true;
        boolean wasRunning = running;
        running = false;
        releaseCaptureResources();
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {
            // ignore
        }
        if (wasRunning) {
            FrameListener listener = activeListener;
            if (listener != null) {
                listener.onStopped(reason);
            }
        }
    }

    private void releaseCaptureResources() {
        if (virtualDisplay != null) {
            try {
                virtualDisplay.release();
            } catch (Exception ignored) {
                // ignore
            }
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try {
                imageReader.setOnImageAvailableListener(null, null);
                imageReader.close();
            } catch (Exception ignored) {
                // ignore
            }
            imageReader = null;
        }
        if (mediaProjection != null) {
            try {
                if (projectionCallback != null) {
                    mediaProjection.unregisterCallback(projectionCallback);
                }
            } catch (Exception ignored) {
                // ignore
            }
            try {
                mediaProjection.stop();
            } catch (Exception ignored) {
                // ignore
            }
            mediaProjection = null;
            projectionCallback = null;
        }
        if (captureThread != null) {
            try {
                captureThread.quitSafely();
            } catch (Exception ignored) {
                // ignore
            }
            captureThread = null;
            captureHandler = null;
        }
    }

    private void notifyError(String message) {
        FrameListener listener = activeListener;
        if (listener != null) {
            listener.onError(message);
        }
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "VIO Screen Sharing",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shown while you are sharing your screen in a VIO Streaming call.");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent openPendingIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        Intent stopIntent = new Intent(this, ScreenShareService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPendingIntent = PendingIntent.getService(this, 1, stopIntent, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("VIO Streaming")
            .setContentText("Sharing your screen in a call")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openPendingIntent)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .addAction(0, "Stop", stopPendingIntent)
            .build();
    }

    @SuppressWarnings("deprecation")
    @Nullable
    private Intent getParcelableIntentExtra(Intent source, String key) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return source.getParcelableExtra(key, Intent.class);
        }
        return source.getParcelableExtra(key);
    }

    @Override
    public void onDestroy() {
        stopCapture("service_destroyed");
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
