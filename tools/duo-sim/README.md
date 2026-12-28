# duo-sim

Screenshots of a URL in a full-screen WKWebView on the iPhone Duo simulator, in every pose.

Needs Xcode 27.3 and the iOS 27.3 runtime. Create the simulator once:

    xcrun simctl create "RE Duo" iPhone-Duo \
      com.apple.CoreSimulator.SimRuntime.iOS-27-3
    xcrun simctl boot "RE Duo"

Run (the URL must be reachable from the Mac):

    tools/duo-sim/shoot.sh http://127.0.0.1:8592/ /tmp/duo-shots

`DUO_UDID` picks a specific simulator (default: the one named "RE Duo"), `DUO_BUILD` the derived data
folder. Output: `{open,half,closed}-{portrait,landscape}.png` and `xcodebuild.log`. Half is a hinge
angle of pi/2. The first load on a new runtime can take over a minute; if the launch fails with
"does not have a process ID", run it again.

## What it shows, and what it does not

- Shows: viewport size, safe-area insets and layout of WebKit on both displays, edge to edge, with
  the system status indicators on top.
- It is **not Safari** (no toolbars) and **not literally a Home Screen web app**: `display-mode:
  standalone` is false, and the manifest, `apple-mobile-web-app-*` tags and status bar style are
  ignored. The user agent may differ too.
- In this host, half folded looks the same as open: no viewport segments, no Device Posture API.
  `screen.width`/`height` report the outer display even when open.
