package io.github.kewnric.next;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The app's side of the countdown card (src/native.js calls these). */
@CapacitorPlugin(name = "NowCard")
public class NowCardPlugin extends Plugin {

    /** items: [{ title, text, start, end }] in milliseconds; an empty list clears the card. */
    @PluginMethod
    public void setPlan(PluginCall call) {
        JSArray items = call.getArray("items", new JSArray());
        if (items.length() == 0) {
            NowCard.clear(getContext());
        } else {
            NowCard.savePlan(getContext(), items.toString());
            NowCard.refresh(getContext());
        }
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        NowCard.clear(getContext());
        call.resolve();
    }

    /** This app's page in Android settings (battery, autostart on Xiaomi / POCO, notifications). */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }
}
