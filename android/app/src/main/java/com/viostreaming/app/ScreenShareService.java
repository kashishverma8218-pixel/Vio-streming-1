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
import android.content.res.Configuration;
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
 *
 * Pipeline optimizations over naive per-frame allocations:
 *  - Reuses Bitmap and ByteArrayOutputStream buffers across frames to cut GC churn.
 *  - Skips unchanged/static frames via sampled pixel hashing (with 1.5s keepalive)
 *    to reduce CPU, battery drain, and Capacitor bridge serialization load.
 *  - Adapts capture interval upward if JPEG encoding exceeds 60ms on slower devices.
 *  - Dynamically resizes VirtualDisplay + ImageReader on device orientation changes.
 *  - Uses stopService() in requestStop() to avoid Android 8–15 background start exceptions.
 *
 * NOTE: Because this Capacitor WebView app has no native org.webrtc VideoCapturer SDK,
 * frames still cross into JS WebRTC via Capacitor events. True zero-copy hardware encoding
 * would require migrating WebRTC media transport to a native Android WebRTC SDK.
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
    private static final long KEEPALIVE_FRAME_INTERVAL_MS = 1500L;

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

    private Bitmap reusableRawBitmap;
    private Bitmap reusableCroppedBitmap;
    private int[] reusableRowBuf;
    private final ByteArrayOutputStream reusableBaos = new ByteArrayOutputStream(64 * 1024);

    private int requestedMaxWidth = 640;
    private int requestedMaxHeight = 960;
    private int captureWidth = 640;
    private int captureHeight = 960;
    private int densityDpi = DisplayMetrics.DENSITY_DEFAULT;
    private long baseFrameIntervalMs = 125L;
    private long effectiveFrameIntervalMs = 125L;
    private int jpegQuality = 55;
    private long lastFrameSentMs = 0L;
    private long lastFrameHash = 0L;
    private boolean hasLastFrameHash = false;
    private volatile boolean stopping = false;

    public static void setListener(@Nullable FrameListener listener) {
        activeListener = listener;
    }

    public static boolean isRunning() {
        return running;
    }

    /**
     * Always uses stopService() instead of startService() so stopping from onDestroy()
     * or background callbacks never throws IllegalStateException on Android 8–15.
     */
    public static void requestStop(Context context) {
        if (context == null) return;
        try {
            Intent stopIntent = new Intent(context, ScreenShareService.class);
            context.stopService(stopIntent);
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

        // Prevent leaking an existing MediaProjection if ACTION_START is delivered twice.
        if (running || mediaProjection != null) {
            stopCapture("restarted");
        }

        stopping = false;
        hasLastFrameHash = false;
        lastFrameSentMs = 0L;

        int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
        Intent resultData = getParcelableIntentExtra(intent, EXTRA_RESULT_DATA);
        requestedMaxWidth = Math.max(240, Math.min(1280, intent.getIntExtra(EXTRA_MAX_WIDTH, 640)));
        requestedMaxHeight = Math.max(240, Math.min(1280, intent.getIntExtra(EXTRA_MAX_HEIGHT, 960)));
        int fps = Math.max(4, Math.min(15, intent.getIntExtra(EXTRA_FPS, 8)));
        jpegQuality = Math.max(30, Math.min(80, intent.getIntExtra(EXTRA_QUALITY, 55)));
        baseFrameIntervalMs = 1000L / fps;
        effectiveFrameIntervalMs = baseFrameIntervalMs;

        if (resultCode != Activity.RESULT_OK || resultData == null) {
            notifyError("Screen capture permission was not granted.");
            stopSelf();
            return START_NOT_STICKY;
        }

        // Android 14+ (API 34+) requires startForeground with mediaProjection type BEFORE getMediaProjection().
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

        startCapture(resultCode, resultData);
        return START_NOT_STICKY;
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (!running || stopping || virtualDisplay == null || captureHandler == null) return;
        captureHandler.post(this::handleDisplayResize);
    }

    private void handleDisplayResize() {
        if (!running || stopping || virtualDisplay == null || mediaProjection == null) return;
        int prevW = captureWidth;
        int prevH = captureHeight;
        computeScaledDimensions(requestedMaxWidth, requestedMaxHeight);
        if (captureWidth == prevW && captureHeight == prevH) return;

        try {
            ImageReader oldReader = imageReader;
            ImageReader nextReader = ImageReader.newInstance(
                captureWidth,
                captureHeight,
                PixelFormat.RGBA_8888,
                2
            );
            nextReader.setOnImageAvailableListener(this::handleImageAvailable, captureHandler);
            virtualDisplay.resize(captureWidth, captureHeight, densityDpi);
            virtualDisplay.setSurface(nextReader.getSurface());
            imageReader = nextReader;
            hasLastFrameHash = false;
            releaseReusableBitmaps();
            if (oldReader != null) {
                try {
                    oldReader.setOnImageAvailableListener(null, null);
                    oldReader.close();
                } catch (Exception ignored) {
                    // ignore
                }
            }
        } catch (Exception ignored) {
            // Keep existing capture surface if runtime resize fails on an OEM ROM
        }
    }

    private void startCapture(int resultCode, Intent resultData) {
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

            computeScaledDimensions(requestedMaxWidth, requestedMaxHeight);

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
            notifyError("Failed to start screen capture.");
            stopCapture("start_failed");
            stopSelf();
        }
    }

    private void computeScaledDimensions(int maxW, int maxH) {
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

        // Swap max bounds automatically in landscape so aspect ratio stays crisp.
        boolean isLandscape = srcW > srcH;
        int targetMaxW = isLandscape ? Math.max(maxW, maxH) : Math.min(maxW, maxH);
        int targetMaxH = isLandscape ? Math.min(maxW, maxH) : Math.max(maxW, maxH);

        float scale = Math.min(1f, Math.min((float) targetMaxW / srcW, (float) targetMaxH / srcH));
        // Keep even dimensions for broad video encoder compatibility.
        captureWidth = Math.max(2, (Math.round(srcW * scale) / 2) * 2);
        captureHeight = Math.max(2, (Math.round(srcH * scale) / 2) * 2);
    }

    private long computeSampledFrameHash(ByteBuffer buffer, int capacity) {
        long hash = 1125899906842597L;
        if (capacity <= 0) return hash;
        int step = Math.max(4, (capacity / 64) & ~3);
        for (int i = 0; i < capacity; i += step) {
            hash = 31L * hash + (buffer.get(i) & 0xff);
        }
        return hash;
    }

    private void handleImageAvailable(ImageReader reader) {
        if (stopping) return;
        Image image = null;
        try {
            image = reader.acquireLatestImage();
            if (image == null) return;

            long now = System.currentTimeMillis();
            if (now - lastFrameSentMs < effectiveFrameIntervalMs) {
                return;
            }
            FrameListener listener = activeListener;
            if (listener == null) {
                return;
            }

            Image.Plane[] planes = image.getPlanes();
            if (planes == null || planes.length == 0) return;
            ByteBuffer buffer = planes[0].getBuffer();
            int width = image.getWidth();
            int height = image.getHeight();
            int pixelStride = planes[0].getPixelStride();
            int rowStride = planes[0].getRowStride();

            // Skip sending identical static screen frames unless keepalive window elapsed.
            long frameHash = computeSampledFrameHash(buffer, buffer.remaining());
            if (hasLastFrameHash && frameHash == lastFrameHash && (now - lastFrameSentMs) < KEEPALIVE_FRAME_INTERVAL_MS) {
                return;
            }

            long encodeStartMs = System.currentTimeMillis();
            buffer.rewind();
            int rowPadding = rowStride - pixelStride * width;
            int bitmapWidth = Math.max(width, width + (pixelStride > 0 ? rowPadding / pixelStride : 0));

            if (reusableRawBitmap == null
                || reusableRawBitmap.isRecycled()
                || reusableRawBitmap.getWidth() != bitmapWidth
                || reusableRawBitmap.getHeight() != height) {
                if (reusableRawBitmap != null && !reusableRawBitmap.isRecycled()) {
                    reusableRawBitmap.recycle();
                }
                reusableRawBitmap = Bitmap.createBitmap(bitmapWidth, height, Bitmap.Config.ARGB_8888);
            }
            reusableRawBitmap.copyPixelsFromBuffer(buffer);

            Bitmap output = reusableRawBitmap;
            if (bitmapWidth != width) {
                if (reusableCroppedBitmap == null
                    || reusableCroppedBitmap.isRecycled()
                    || reusableCroppedBitmap.getWidth() != width
                    || reusableCroppedBitmap.getHeight() != height) {
                    if (reusableCroppedBitmap != null && !reusableCroppedBitmap.isRecycled()) {
                        reusableCroppedBitmap.recycle();
                    }
                    reusableCroppedBitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                }
                int needed = width * height;
                if (reusableRowBuf == null || reusableRowBuf.length != needed) {
                    reusableRowBuf = new int[needed];
                }
                reusableRawBitmap.getPixels(reusableRowBuf, 0, width, 0, 0, width, height);
                reusableCroppedBitmap.setPixels(reusableRowBuf, 0, width, 0, 0, width, height);
                output = reusableCroppedBitmap;
            }

            reusableBaos.reset();
            output.compress(Bitmap.CompressFormat.JPEG, jpegQuality, reusableBaos);
            String base64 = Base64.encodeToString(reusableBaos.toByteArray(), Base64.NO_WRAP);

            long encodeDurationMs = System.currentTimeMillis() - encodeStartMs;
            // Adaptive pacing: back off gently on lower-end CPUs to prevent UI jank & overheating.
            if (encodeDurationMs > 60L) {
                effectiveFrameIntervalMs = Math.min(333L, Math.max(baseFrameIntervalMs, encodeDurationMs * 2L));
            } else {
                effectiveFrameIntervalMs = baseFrameIntervalMs;
            }

            lastFrameHash = frameHash;
            hasLastFrameHash = true;
            lastFrameSentMs = now;
            listener.onFrame("data:image/jpeg;base64," + base64, width, height, now);
        } catch (Exception ignored) {
            // Skip malformed frame without crashing the active call
        } finally {
            if (image != null) {
                try {
                    image.close();
                } catch (Exception ignored) {
                    // ignore
                }
            }
        }
    }

    private void releaseReusableBitmaps() {
        if (reusableCroppedBitmap != null && !reusableCroppedBitmap.isRecycled()) {
            reusableCroppedBitmap.recycle();
        }
        reusableCroppedBitmap = null;
        if (reusableRawBitmap != null && !reusableRawBitmap.isRecycled()) {
            reusableRawBitmap.recycle();
        }
        reusableRawBitmap = null;
        reusableRowBuf = null;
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
        releaseReusableBitmaps();
        reusableBaos.reset();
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
    public void onTaskRemoved(Intent rootIntent) {
        stopCapture("task_removed");
        stopSelf();
        super.onTaskRemoved(rootIntent);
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
