import XCTest

final class Shoot: XCTestCase {
  func testShoot() throws {
    continueAfterFailure = false
    let env = ProcessInfo.processInfo.environment
    let url = try XCTUnwrap(env["SHOOT_URL"]), out = try XCTUnwrap(env["SHOOT_OUT"])
    let device = XCUIDevice.shared
    let hinge = try XCTUnwrap(device.hinge, "needs an iPhone Duo simulator")
    let app = XCUIApplication()
    app.launchArguments = ["-url", url]
    device.orientation = .portrait
    hinge.angle = .pi
    app.launch()
    XCTAssert(app.webViews.staticTexts.firstMatch.waitForExistence(timeout: 120), "page never showed text")

    let poses: [(String, CGFloat, UIDeviceOrientation)] = [
      // The inner panel is natively landscape: device .portrait gives a wide interface there.
      // Names describe the interface shape, not the XCUIDevice orientation.
      ("open-portrait", .pi, .landscapeLeft), ("open-landscape", .pi, .portrait),
      ("half-portrait", .pi / 2, .landscapeLeft), ("half-landscape", .pi / 2, .portrait),
      ("closed-portrait", 0, .portrait), ("closed-landscape", 0, .landscapeLeft),
    ]
    for (name, angle, orientation) in poses {
      hinge.angle = angle
      device.orientation = orientation
      sleep(5) // display switch, rotation and page resize
      XCTAssert(app.webViews.firstMatch.waitForExistence(timeout: 60))
      // pngRepresentation drops the rotation on the inner display, so redraw upright.
      let shot = XCUIScreen.main.screenshot().image
      let format = UIGraphicsImageRendererFormat()
      format.scale = shot.scale
      let png = UIGraphicsImageRenderer(size: shot.size, format: format).pngData { _ in shot.draw(at: .zero) }
      try png.write(to: URL(fileURLWithPath: "\(out)/\(name).png"))
      print("POSE \(name) angle=\(hinge.angle) size=\(shot.size)")
    }
  }
}
