import UIKit
import WebKit

final class TopinViewController: UIViewController, WKNavigationDelegate, UITextFieldDelegate {
    private let addressField = UITextField()
    private let statusLabel = UILabel()
    private var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.96, green: 0.97, blue: 0.99, alpha: 1)
        title = "Topin"

        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.translatesAutoresizingMaskIntoConstraints = false

        addressField.placeholder = "Paste the temporary casting link"
        addressField.borderStyle = .roundedRect
        addressField.autocapitalizationType = .none
        addressField.autocorrectionType = .no
        addressField.keyboardType = .URL
        addressField.returnKeyType = .go
        addressField.delegate = self
        addressField.translatesAutoresizingMaskIntoConstraints = false

        let openButton = UIButton(type: .system)
        openButton.setTitle("Open", for: .normal)
        openButton.addTarget(self, action: #selector(openCurrentAddress), for: .touchUpInside)
        openButton.translatesAutoresizingMaskIntoConstraints = false

        let browserButton = UIButton(type: .system)
        browserButton.setTitle("Open in Safari", for: .normal)
        browserButton.addTarget(self, action: #selector(openInSafari), for: .touchUpInside)
        browserButton.translatesAutoresizingMaskIntoConstraints = false

        statusLabel.text = "Paste the temporary link shown by the desktop app, or scan the room QR code."
        statusLabel.textColor = .secondaryLabel
        statusLabel.font = .systemFont(ofSize: 12)
        statusLabel.numberOfLines = 0
        statusLabel.translatesAutoresizingMaskIntoConstraints = false

        view.addSubview(addressField)
        view.addSubview(openButton)
        view.addSubview(browserButton)
        view.addSubview(statusLabel)
        view.addSubview(webView)
        let safeArea = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            addressField.topAnchor.constraint(equalTo: safeArea.topAnchor, constant: 10),
            addressField.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor, constant: 12),
            addressField.trailingAnchor.constraint(equalTo: openButton.leadingAnchor, constant: -8),
            addressField.heightAnchor.constraint(equalToConstant: 42),
            openButton.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor, constant: -12),
            openButton.centerYAnchor.constraint(equalTo: addressField.centerYAnchor),
            openButton.widthAnchor.constraint(equalToConstant: 54),
            browserButton.topAnchor.constraint(equalTo: addressField.bottomAnchor, constant: 4),
            browserButton.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor, constant: -12),
            statusLabel.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor, constant: 12),
            statusLabel.trailingAnchor.constraint(equalTo: browserButton.leadingAnchor, constant: -8),
            statusLabel.centerYAnchor.constraint(equalTo: browserButton.centerYAnchor),
            webView.topAnchor.constraint(equalTo: browserButton.bottomAnchor, constant: 6),
            webView.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: safeArea.bottomAnchor),
        ])
    }

    @objc private func openCurrentAddress() {
        loadAddress(addressField.text ?? "")
    }

    @objc private func openInSafari() {
        guard let url = validatedURL(addressField.text ?? "") else {
            statusLabel.text = "Enter a valid Topin temporary HTTPS link."
            return
        }
        UIApplication.shared.open(url)
    }

    func open(url: URL) -> Bool {
        guard validatedURL(url.absoluteString) != nil else { return false }
        addressField.text = url.absoluteString
        loadAddress(url.absoluteString)
        return true
    }

    private func loadAddress(_ value: String) {
        guard let url = validatedURL(value) else {
            statusLabel.text = "Enter a valid Topin temporary HTTPS link."
            return
        }
        addressField.text = url.absoluteString
        statusLabel.text = url.host
        webView.load(URLRequest(url: url))
    }

    private func validatedURL(_ value: String) -> URL? {
        guard let components = URLComponents(string: value.trimmingCharacters(in: .whitespacesAndNewlines)),
              components.scheme?.lowercased() == "https",
              components.user == nil,
              components.password == nil,
              let host = components.host?.lowercased(),
              host.hasSuffix(".trycloudflare.com") else {
            return nil
        }
        return components.url
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        loadAddress(textField.text ?? "")
        textField.resignFirstResponder()
        return true
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url, validatedURL(url.absoluteString) != nil else {
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }
}
