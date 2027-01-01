package com.meowhuiling.topin;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebSettings;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private EditText addressInput;
    private TextView status;
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        buildInterface();
        openIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openIntent(intent);
    }

    private void buildInterface() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(245, 247, 251));
        root.setPadding(dp(12), dp(12), dp(12), dp(8));

        TextView title = new TextView(this);
        title.setText(R.string.app_name);
        title.setTextColor(Color.rgb(36, 48, 69));
        title.setTextSize(20);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        root.addView(title, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout controls = new LinearLayout(this);
        controls.setOrientation(LinearLayout.HORIZONTAL);
        addressInput = new EditText(this);
        addressInput.setSingleLine(true);
        addressInput.setInputType(android.text.InputType.TYPE_CLASS_TEXT
            | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        addressInput.setImeOptions(EditorInfo.IME_ACTION_GO);
        addressInput.setHint(R.string.url_hint);
        controls.addView(addressInput, new LinearLayout.LayoutParams(0, dp(52), 1));

        Button openButton = new Button(this);
        openButton.setText(R.string.open);
        openButton.setOnClickListener((view) -> loadAddress(addressInput.getText().toString()));
        controls.addView(openButton, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(52)));
        root.addView(controls);

        Button browserButton = new Button(this);
        browserButton.setText(R.string.browser);
        browserButton.setOnClickListener((view) -> openInBrowser(addressInput.getText().toString()));
        root.addView(browserButton, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(42)));

        status = new TextView(this);
        status.setText(R.string.ready);
        status.setTextColor(Color.rgb(105, 117, 137));
        status.setTextSize(12);
        status.setPadding(0, dp(5), 0, dp(7));
        root.addView(status);

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (isAllowedUrl(request.getUrl())) return false;
                Toast.makeText(MainActivity.this, R.string.invalid_url, Toast.LENGTH_SHORT).show();
                return true;
            }
        });
        root.addView(webView, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);

        addressInput.setOnEditorActionListener((view, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO) {
                loadAddress(addressInput.getText().toString());
                return true;
            }
            return false;
        });
    }

    private void openIntent(Intent intent) {
        Uri uri = intent == null ? null : intent.getData();
        if (uri != null && isAllowedUrl(uri)) {
            addressInput.setText(uri.toString());
            loadAddress(uri.toString());
        }
    }

    private void loadAddress(String value) {
        Uri uri = Uri.parse(value == null ? "" : value.trim());
        if (!isAllowedUrl(uri)) {
            status.setText(R.string.invalid_url);
            return;
        }
        addressInput.setText(uri.toString());
        status.setText(uri.getHost());
        webView.loadUrl(uri.toString());
    }

    private void openInBrowser(String value) {
        Uri uri = Uri.parse(value == null ? "" : value.trim());
        if (!isAllowedUrl(uri)) {
            status.setText(R.string.invalid_url);
            return;
        }
        startActivity(new Intent(Intent.ACTION_VIEW, uri));
    }

    private boolean isAllowedUrl(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme()) || uri.getUserInfo() != null) {
            return false;
        }
        String host = uri.getHost();
        return host != null && host.toLowerCase(java.util.Locale.ROOT).endsWith(".trycloudflare.com");
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
