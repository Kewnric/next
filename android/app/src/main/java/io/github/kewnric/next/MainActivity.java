package io.github.kewnric.next;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NowCardPlugin.class);   // the countdown card (NowCard.java)
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
