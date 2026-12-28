import SwiftUI
import WebKit
struct Web: UIViewRepresentable {
  func makeUIView(context: Context) -> WKWebView {
    let v = WKWebView()
    v.scrollView.contentInsetAdjustmentBehavior = .never
    v.isOpaque = false
    let u = UserDefaults.standard.string(forKey: "url") ?? "http://127.0.0.1:8592/probe.html"
    v.load(URLRequest(url: URL(string: u)!))
    return v
  }
  func updateUIView(_ v: WKWebView, context: Context) {}
}
@main struct Host: App { var body: some Scene { WindowGroup { Web().ignoresSafeArea() } } }
