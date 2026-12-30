import AVFoundation
import SwiftUI
import UIKit

/// The camera screen for scanning the pairing QR code shown in Owlto → Settings → Devices
/// on a Mac. Handles camera authorization, missing camera hardware (such as the Simulator),
/// and non-Owlto QR codes in place without forcing the user to reopen the scanner.
struct QRScannerView: View {
  var onInvite: (RemoteInvite) -> Void
  var onManualFallback: () -> Void
  @Environment(\.dismiss) private var dismiss
  @Environment(\.scenePhase) private var scenePhase

  private enum CameraState: Equatable {
    case checking
    case requestingPermission
    case ready
    case denied
    case unavailable
  }

  private enum ScanWarning: Equatable {
    case installLink
    case unrelated

    var message: LocalizedStringKey {
      switch self {
      case .installLink:
        return "That QR code installs Owlto. On your Mac, click Continue to show the pairing QR code."
      case .unrelated:
        return "That QR code is not an Owlto pairing code."
      }
    }
  }

  @State private var cameraState: CameraState = .checking
  @State private var warning: ScanWarning?

  var body: some View {
    ZStack {
      Color.black.ignoresSafeArea()
      switch cameraState {
      case .checking:
        viewfinderFrame
      case .requestingPermission:
        viewfinderFrame
        bottomPrompt {
          Text("Allow camera access to scan the QR code on your Mac.")
            .font(.footnote)
            .foregroundStyle(.white)
            .multilineTextAlignment(.center)
            .padding(16)
            .background(.black.opacity(0.65), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
      case .ready:
        CameraPreview { scanned in
          handleScanned(scanned)
        }
        .ignoresSafeArea()
        .accessibilityLabel(Text("Camera viewfinder. Point at the QR code on your Mac."))
        viewfinderFrame
        bottomPrompt {
          VStack(spacing: 12) {
            if let warning {
              HStack(alignment: .top, spacing: 10) {
                Image(systemName: "exclamationmark.circle.fill")
                  .foregroundStyle(.yellow)
                  .accessibilityHidden(true)
                Text(warning.message)
                  .font(.footnote.weight(.medium))
                  .foregroundStyle(.white)
                  .multilineTextAlignment(.leading)
              }
              .padding(14)
              .frame(maxWidth: 360, alignment: .leading)
              .background(.black.opacity(0.82), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
              .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                  .strokeBorder(.yellow.opacity(0.45), lineWidth: 1)
              )
            } else {
              Text("Point the camera at the QR code in Owlto → Settings → Devices on your Mac.")
                .font(.footnote)
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .padding(14)
                .frame(maxWidth: 360)
                .background(.black.opacity(0.65), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            }
            Button {
              onManualFallback()
            } label: {
              Text("Enter pairing code instead")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.white.opacity(0.88))
                .padding(.horizontal, 16)
                .frame(minHeight: 44)
                .contentShape(Capsule())
            }
          }
        }
      case .denied:
        recoveryCard(
          systemImage: "camera.fill",
          title: "Allow camera access",
          message: "Turn on Camera for Owlto in Settings so you can scan the QR code on your Mac."
        ) {
          Button {
            if let url = URL(string: UIApplication.openSettingsURLString) {
              UIApplication.shared.open(url)
            }
          } label: {
            Text("Open Settings")
              .font(.body.weight(.semibold))
              .foregroundStyle(.black)
              .frame(maxWidth: .infinity, minHeight: 48)
              .background(.white, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
          }
          Button {
            onManualFallback()
          } label: {
            Text("Enter pairing code instead")
              .font(.subheadline.weight(.medium))
              .foregroundStyle(.white.opacity(0.85))
              .frame(maxWidth: .infinity, minHeight: 44)
          }
        }
      case .unavailable:
        recoveryCard(
          systemImage: "qrcode",
          title: "Camera unavailable",
          message: "This device cannot scan a QR code right now. Enter the pairing code shown on your Mac instead."
        ) {
          Button {
            onManualFallback()
          } label: {
            Text("Enter pairing code")
              .font(.body.weight(.semibold))
              .foregroundStyle(.black)
              .frame(maxWidth: .infinity, minHeight: 48)
              .background(.white, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
          }
        }
      }
    }
    .tint(.white)
    .toolbarColorScheme(.dark, for: .navigationBar)
    .toolbar {
      ToolbarItem(placement: .cancellationAction) {
        Button("Cancel") { dismiss() }
          .foregroundStyle(.white)
      }
    }
    .task {
      await checkCameraAccess(requestIfNeeded: true)
    }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active {
        Task { await checkCameraAccess(requestIfNeeded: false) }
      }
    }
  }

  private var viewfinderFrame: some View {
    RoundedRectangle(cornerRadius: 24, style: .continuous)
      .stroke(.white.opacity(0.9), lineWidth: 3)
      .frame(width: 248, height: 248)
      .accessibilityHidden(true)
  }

  private func bottomPrompt<Content: View>(@ViewBuilder content: () -> Content) -> some View {
    VStack {
      Spacer()
      content()
        .padding(.horizontal, 24)
        .padding(.bottom, 20)
    }
  }

  private func recoveryCard<Actions: View>(
    systemImage: String,
    title: LocalizedStringKey,
    message: LocalizedStringKey,
    @ViewBuilder actions: () -> Actions
  ) -> some View {
    VStack(spacing: 16) {
      Image(systemName: systemImage)
        .font(.system(size: 36, weight: .semibold))
        .foregroundStyle(.white)
        .accessibilityHidden(true)
      Text(title)
        .font(.title3.weight(.bold))
        .foregroundStyle(.white)
        .multilineTextAlignment(.center)
        .accessibilityAddTraits(.isHeader)
      Text(message)
        .font(.subheadline)
        .foregroundStyle(.white.opacity(0.82))
        .multilineTextAlignment(.center)
      VStack(spacing: 8) {
        actions()
      }
      .padding(.top, 6)
    }
    .padding(28)
    .frame(maxWidth: 380)
  }

  private func checkCameraAccess(requestIfNeeded: Bool) async {
    let hasCamera = AVCaptureDevice.default(for: .video) != nil
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      cameraState = hasCamera ? .ready : .unavailable
    case .notDetermined:
      guard hasCamera else {
        cameraState = .unavailable
        return
      }
      guard requestIfNeeded else { return }
      cameraState = .requestingPermission
      let granted = await AVCaptureDevice.requestAccess(for: .video)
      cameraState = granted ? .ready : .denied
    case .denied:
      cameraState = .denied
    case .restricted:
      cameraState = .unavailable
    @unknown default:
      cameraState = .unavailable
    }
  }

  private func handleScanned(_ code: String) {
    switch ScannedQR(code) {
    case .invite(let invite):
      UINotificationFeedbackGenerator().notificationOccurred(.success)
      onInvite(invite)
      dismiss()
    case .installLink:
      UINotificationFeedbackGenerator().notificationOccurred(.warning)
      withAnimation(.easeOut(duration: 0.2)) { warning = .installLink }
    case .unrelated:
      UINotificationFeedbackGenerator().notificationOccurred(.warning)
      withAnimation(.easeOut(duration: 0.2)) { warning = .unrelated }
    }
  }
}

private struct CameraPreview: UIViewRepresentable {
  var onCode: (String) -> Void

  func makeCoordinator() -> Coordinator { Coordinator(onCode: onCode) }

  func makeUIView(context: Context) -> PreviewView {
    let view = PreviewView()
    let session = context.coordinator.session
    view.previewLayer.session = session
    view.previewLayer.videoGravity = .resizeAspectFill
    guard let device = AVCaptureDevice.default(for: .video),
          let input = try? AVCaptureDeviceInput(device: device),
          session.canAddInput(input)
    else { return view }
    session.addInput(input)
    let output = AVCaptureMetadataOutput()
    guard session.canAddOutput(output) else { return view }
    session.addOutput(output)
    output.setMetadataObjectsDelegate(context.coordinator, queue: .main)
    output.metadataObjectTypes = [.qr]
    DispatchQueue.global(qos: .userInitiated).async { session.startRunning() }
    return view
  }

  func updateUIView(_ uiView: PreviewView, context: Context) {
    context.coordinator.onCode = onCode
  }

  static func dismantleUIView(_ uiView: PreviewView, coordinator: Coordinator) {
    let session = coordinator.session
    DispatchQueue.global(qos: .userInitiated).async { session.stopRunning() }
  }

  final class Coordinator: NSObject, AVCaptureMetadataOutputObjectsDelegate {
    let session = AVCaptureSession()
    var onCode: (String) -> Void
    private var finished = false
    private var lastRejected: (value: String, at: Date)?

    init(onCode: @escaping (String) -> Void) {
      self.onCode = onCode
    }

    func metadataOutput(
      _ output: AVCaptureMetadataOutput,
      didOutput metadataObjects: [AVMetadataObject],
      from connection: AVCaptureConnection
    ) {
      guard !finished,
            let code = metadataObjects
              .compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue })
              .first
      else { return }

      if RemoteInvite(code) != nil {
        finished = true
        onCode(code)
        return
      }

      // Throttle repeated callbacks for the exact same invalid QR code, while immediately
      // accepting a new QR code as soon as the Mac screen changes.
      let now = Date()
      if let lastRejected, lastRejected.value == code, now.timeIntervalSince(lastRejected.at) < 2.5 {
        return
      }
      lastRejected = (code, now)
      onCode(code)
    }
  }

  final class PreviewView: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
  }
}
