package com.viostreaming.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor plugin bridging Android's MediaProjection API to VIO Streaming WebRTC calls.
 * Always requires explicit user consent via the system screen-capture dialog.
 */
@CapacitorPlugin(name = "VioScreenShare")
public class ScreenSharePlugin extends Plugin {
    private PluginCall pendingStartCall;
    private int requestedMaxWidth = 720;
    private int requestedMaxHeight = 1280;
    private int requestedFps = 8;
    private int requestedQuality = 60;

    @Override
    public void load() {
        super.load();
        ScreenShareService.setListener(new ScreenShareService.FrameListener() {
            @Override
            public void onFrame(String dataUrl, int width, int height, long timestampMs) {
                JSObject payload = new JSObject();
                payload.put("dataUrl", dataUrl);
                payload.put("width", width);
                payload.put("height", height);
                payload.put("timestampMs", timestampMs);
                notifyListeners("screenFrame", payload);
            }

            @Override
            public void onStarted(int width, int height) {
                PluginCall call = pendingStartCall;
                pendingStartCall = null;
                if (call != null) {
                    JSObject res = new JSObject();
                    res.put("started", true);
                    res.put("width", width);
                    res.put("height", height);
                    call.resolve(res);
                }
            }

            @Override
            public void onStopped(String reason) {
                JSObject payload = new JSObject();
                payload.put("reason", reason != null ? reason : "stopped");
                notifyListeners("screenShareStopped", payload);
            }

            @Override
            public void onError(String message) {
                PluginCall call = pendingStartCall;
                pendingStartCall = null;
                if (call != null) {
                    call.reject(message != null ? message : "Screen capture failed.", "FOREGROUND_SERVICE_FAILED");
                }
            }
        });
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject res = new JSObject();
        res.put("supported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP);
        res.put("apiLevel", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    @PluginMethod
    public void startScreenShare(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable.", "UNSUPPORTED");
            return;
        }
        MediaProjectionManager manager =
            (MediaProjectionManager) activity.getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            call.reject("MediaProjection is not supported on this device.", "UNSUPPORTED");
            return;
        }
        if (pendingStartCall != null) {
            call.reject("A screen capture permission prompt is already open.", "CANCELLED");
            return;
        }

        requestedMaxWidth = Math.max(240, Math.min(1280, call.getInt("maxWidth", 640)));
        requestedMaxHeight = Math.max(240, Math.min(1280, call.getInt("maxHeight", 960)));
        requestedFps = Math.max(4, Math.min(15, call.getInt("fps", 8)));
        requestedQuality = Math.max(30, Math.min(80, call.getInt("quality", 55)));

        pendingStartCall = call;
        try {
            Intent captureIntent = manager.createScreenCaptureIntent();
            startActivityForResult(call, captureIntent, "handleScreenCaptureResult");
        } catch (Exception e) {
            pendingStartCall = null;
            call.reject("Could not open Android screen capture prompt.", "UNSUPPORTED", e);
        }
    }

    @ActivityCallback
    private void handleScreenCaptureResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            pendingStartCall = null;
            return;
        }
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            pendingStartCall = null;
            if (result != null && result.getResultCode() == Activity.RESULT_CANCELED) {
                call.reject("Screen capture permission was denied or cancelled.", "PERMISSION_DENIED");
            } else {
                call.reject("Screen capture permission was not granted.", "PERMISSION_DENIED");
            }
            return;
        }

        // Restore pendingStartCall in case Android recreated MainActivity while the consent dialog was open.
        pendingStartCall = call;
        try {
            Intent serviceIntent = new Intent(getContext(), ScreenShareService.class);
            serviceIntent.setAction(ScreenShareService.ACTION_START);
            serviceIntent.putExtra(ScreenShareService.EXTRA_RESULT_CODE, result.getResultCode());
            serviceIntent.putExtra(ScreenShareService.EXTRA_RESULT_DATA, result.getData());
            serviceIntent.putExtra(ScreenShareService.EXTRA_MAX_WIDTH, requestedMaxWidth);
            serviceIntent.putExtra(ScreenShareService.EXTRA_MAX_HEIGHT, requestedMaxHeight);
            serviceIntent.putExtra(ScreenShareService.EXTRA_FPS, requestedFps);
            serviceIntent.putExtra(ScreenShareService.EXTRA_QUALITY, requestedQuality);
            ContextCompat.startForegroundService(getContext(), serviceIntent);
        } catch (Exception e) {
            pendingStartCall = null;
            call.reject("Android foreground service failed to start.", "FOREGROUND_SERVICE_FAILED", e);
        }
    }

    @PluginMethod
    public void stopScreenShare(PluginCall call) {
        pendingStartCall = null;
        ScreenShareService.requestStop(getContext());
        JSObject res = new JSObject();
        res.put("stopped", true);
        call.resolve(res);
    }

    @Override
    protected void handleOnDestroy() {
        pendingStartCall = null;
        ScreenShareService.requestStop(getContext());
        ScreenShareService.setListener(null);
        super.handleOnDestroy();
    }
}
