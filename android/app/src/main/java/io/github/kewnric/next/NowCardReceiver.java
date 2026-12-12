package io.github.kewnric.next;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Wakes the countdown card: at each start or end, after a reboot, after an update. */
public class NowCardReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        NowCard.refresh(ctx);
    }
}
