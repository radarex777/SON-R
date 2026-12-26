import ARKit
import UIKit
import simd
import CoreVideo

/// Captures two optical ranges from almost the same listening position.
/// Never derives acoustic phase, electronic latency, or level from the depth map.
final class LidarController: UIViewController, ARSessionDelegate {
    static var supported: Bool {
        ARWorldTrackingConfiguration.isSupported &&
        ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)
    }

    var onFinish: (((Double, Double)?) -> Void)?
    private let preview = ARSCNView()
    private let live = UILabel()
    private let quality = UILabel()
    private let aLabel = UILabel()
    private let bLabel = UILabel()
    private let aButton = UIButton(type: .system)
    private let bButton = UIButton(type: .system)
    private let apply = UIButton(type: .system)
    private let reset = UIButton(type: .system)
    private var timer: Timer?
    private let accent = UIColor(red: 0.38, green: 0.89, blue: 0.81, alpha: 1)
    private struct Reading {
        let meters: Double
        let position: SIMD3<Float>
        let time: TimeInterval
    }
    private var latest: Reading?
    private var a: Reading?
    private var b: Reading?
    private var interrupted = false
    private var finished = false
    private var lastTimestamp: TimeInterval = -1

    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        view.backgroundColor = UIColor(red: 0.063, green: 0.094, blue: 0.125, alpha: 1)
        let guide = view.safeAreaLayoutGuide
        let title = makeLabel("Delay · LiDAR", size: 21, bold: true)
        let back = makeButton("Cancelar", action: #selector(cancel), filled: false)
        let header = UIStackView(arrangedSubviews: [title, back])
        header.axis = .horizontal; header.alignment = .center; header.spacing = 12
        header.translatesAutoresizingMaskIntoConstraints = false
        back.setContentHuggingPriority(.required, for: .horizontal)
        view.addSubview(header)
        preview.translatesAutoresizingMaskIntoConstraints = false
        preview.clipsToBounds = true
        preview.layer.cornerRadius = 16
        preview.session.delegate = self
        preview.session.delegateQueue = .main
        view.addSubview(preview)
        let reticle = ReticleView(frame: .zero)
        reticle.isUserInteractionEnabled = false
        reticle.translatesAutoresizingMaskIntoConstraints = false
        preview.addSubview(reticle)

        let scroll = UIScrollView()
        scroll.translatesAutoresizingMaskIntoConstraints = false
        scroll.alwaysBounceVertical = false
        view.addSubview(scroll)
        let panel = UIStackView()
        panel.axis = .vertical; panel.spacing = 12
        panel.translatesAutoresizingMaskIntoConstraints = false
        scroll.addSubview(panel)
        live.text = "— m"; live.textAlignment = .center
        live.font = .monospacedDigitSystemFont(ofSize: 38, weight: .semibold)
        live.textColor = accent
        quality.text = "Buscando profundidad…"; quality.textAlignment = .center
        quality.font = .preferredFont(forTextStyle: .subheadline)
        quality.textColor = .secondaryLabel; quality.numberOfLines = 0
        panel.addArrangedSubview(live)
        panel.addArrangedSubview(quality)
        let instruction = makeLabel("Desde el mismo punto de escucha, apunta al frente acústico de la bocina principal y luego al refuerzo. Gira sin caminar; evita rejillas abiertas o superficies reflectantes.", size: 14)
        instruction.textColor = .secondaryLabel
        panel.addArrangedSubview(instruction)
        configureCapture(aButton, title: "Capturar principal", action: #selector(captureA))
        configureCapture(bButton, title: "Capturar refuerzo", action: #selector(captureB))
        for label in [aLabel, bLabel] {
            label.font = .monospacedDigitSystemFont(ofSize: 17, weight: .semibold)
            label.textAlignment = .right; label.textColor = .white
            label.setContentHuggingPriority(.required, for: .horizontal)
        }
        panel.addArrangedSubview(captureRow(aButton, aLabel))
        panel.addArrangedSubview(captureRow(bButton, bLabel))
        configureCapture(apply, title: "Usar ambas distancias en Delay", action: #selector(commit), filled: true)
        panel.addArrangedSubview(apply)
        configureCapture(reset, title: "Reiniciar mediciones", action: #selector(resetReadings))
        panel.addArrangedSubview(reset)
        let note = makeLabel("Medición óptica orientativa (0.25–5 m). El centro acústico de la bocina puede no coincidir con la superficie visible. Verifica la alineación real mediante audio.", size: 12)
        note.textColor = .secondaryLabel; panel.addArrangedSubview(note)

        NSLayoutConstraint.activate([
            header.topAnchor.constraint(equalTo: guide.topAnchor, constant: 8),
            header.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 16),
            header.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -16),
            preview.topAnchor.constraint(equalTo: header.bottomAnchor, constant: 8),
            preview.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 16),
            preview.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -16),
            preview.heightAnchor.constraint(equalTo: guide.heightAnchor, multiplier: 0.39),
            reticle.centerXAnchor.constraint(equalTo: preview.centerXAnchor),
            reticle.centerYAnchor.constraint(equalTo: preview.centerYAnchor),
            reticle.widthAnchor.constraint(equalToConstant: 64),
            reticle.heightAnchor.constraint(equalToConstant: 64),
            scroll.topAnchor.constraint(equalTo: preview.bottomAnchor, constant: 10),
            scroll.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 16),
            scroll.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -16),
            scroll.bottomAnchor.constraint(equalTo: guide.bottomAnchor, constant: -4),
            panel.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor),
            panel.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
            panel.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
            panel.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -8),
            panel.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor)
        ])
        updateControls()
    }

    private func makeLabel(_ text: String, size: CGFloat, bold: Bool = false) -> UILabel {
        let label = UILabel()
        label.font = .systemFont(ofSize: size, weight: bold ? .semibold : .regular)
        label.numberOfLines = 0; label.text = text; label.textColor = .white
        return label
    }
    private func makeButton(_ title: String, action: Selector, filled: Bool) -> UIButton {
        let button = UIButton(type: .system)
        configureCapture(button, title: title, action: action, filled: filled)
        return button
    }
    private func configureCapture(_ button: UIButton, title: String, action: Selector, filled: Bool = false) {
        var config = filled ? UIButton.Configuration.filled() : UIButton.Configuration.tinted()
        config.title = title
        config.baseBackgroundColor = filled ? accent : UIColor(red: 0.15, green: 0.23, blue: 0.27, alpha: 1)
        config.baseForegroundColor = filled ? .black : accent
        config.cornerStyle = .medium
        config.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 12)
        button.configuration = config
        button.titleLabel?.numberOfLines = 0
        button.addTarget(self, action: action, for: .touchUpInside)
        button.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
    }
    private func captureRow(_ button: UIButton, _ label: UILabel) -> UIStackView {
        let row = UIStackView(arrangedSubviews: [button, label])
        row.axis = .horizontal; row.alignment = .center; row.spacing = 12
        return row
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        startSession()
        timer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { [weak self] _ in self?.sample() }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        timer?.invalidate(); timer = nil
        preview.session.pause()
    }

    private func startSession() {
        guard Self.supported else { quality.text = "LiDAR no disponible."; return }
        let configuration = ARWorldTrackingConfiguration()
        configuration.frameSemantics.insert(.sceneDepth)
        preview.session.run(configuration, options: [.resetTracking, .removeExistingAnchors])
        lastTimestamp = -1
    }

    func sessionWasInterrupted(_ session: ARSession) {
        interrupted = true
        resetReadings()
        quality.text = "Cámara interrumpida. Vuelve a medir al regresar."
    }
    func sessionInterruptionEnded(_ session: ARSession) {
        interrupted = false
        resetReadings()
        startSession()
    }
    func session(_ session: ARSession, didFailWithError error: Error) {
        interrupted = true
        resetReadings()
        quality.text = "Error de cámara: \(error.localizedDescription)"
    }

    private func sample() {
        guard !finished, !interrupted else { return }
        guard preview.bounds.width > 0, preview.bounds.height > 0,
              let frame = preview.session.currentFrame else { invalidate("Buscando profundidad…"); return }
        let now = ProcessInfo.processInfo.systemUptime
        guard now - frame.timestamp < 0.5, frame.timestamp > lastTimestamp else {
            if let latest = latest, now - latest.time > 0.5 { invalidate("Lectura detenida. Espera una nueva imagen.") }
            return
        }
        lastTimestamp = frame.timestamp
        guard case .normal = frame.camera.trackingState else { invalidate("Seguimiento limitado. Mantén el teléfono estable."); return }
        guard let depth = frame.sceneDepth, let confidence = depth.confidenceMap else {
            invalidate("No hay profundidad válida. Apunta a una superficie sólida."); return
        }
        let orientation = view.window?.windowScene?.interfaceOrientation ?? .portrait
        let imagePoint = CGPoint(x: 0.5, y: 0.5).applying(frame.displayTransform(for: orientation, viewportSize: preview.bounds.size).inverted())
        let map = depth.depthMap
        let w = CVPixelBufferGetWidth(map), h = CVPixelBufferGetHeight(map)
        guard w > 5, h > 5, CVPixelBufferGetWidth(confidence) == w, CVPixelBufferGetHeight(confidence) == h, CVPixelBufferGetPixelFormatType(confidence) == kCVPixelFormatType_OneComponent8,
              imagePoint.x.isFinite, imagePoint.y.isFinite, (0...1).contains(imagePoint.x), (0...1).contains(imagePoint.y) else {
            invalidate("Datos de profundidad no disponibles."); return
        }
        let pixelX = min(w - 3, max(2, Int(imagePoint.x * CGFloat(w))))
        let pixelY = min(h - 3, max(2, Int(imagePoint.y * CGFloat(h))))
        guard CVPixelBufferGetPixelFormatType(map) == kCVPixelFormatType_DepthFloat32,
              CVPixelBufferLockBaseAddress(map, .readOnly) == kCVReturnSuccess else {
            invalidate("No se pudo leer el mapa de profundidad."); return
        }
        defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
        guard CVPixelBufferLockBaseAddress(confidence, .readOnly) == kCVReturnSuccess else {
            invalidate("No se pudo leer la confianza."); return
        }
        defer { CVPixelBufferUnlockBaseAddress(confidence, .readOnly) }
        guard let depthBase = CVPixelBufferGetBaseAddress(map), let confidenceBase = CVPixelBufferGetBaseAddress(confidence) else {
            invalidate("Sin datos de profundidad."); return
        }
        let intrinsics = frame.camera.intrinsics
        let sx = Double(frame.camera.imageResolution.width) / Double(w)
        let sy = Double(frame.camera.imageResolution.height) / Double(h)
        let fx = Double(intrinsics.columns.0.x), fy = Double(intrinsics.columns.1.y)
        guard fx > 0, fy > 0 else { invalidate("Cámara sin calibración disponible."); return }
        let cx = Double(intrinsics.columns.2.x), cy = Double(intrinsics.columns.2.y)
        var values: [Double] = []
        var high = 0
        for y in (pixelY-2)...(pixelY+2) {
            let zRow = depthBase.advanced(by: y * CVPixelBufferGetBytesPerRow(map)).assumingMemoryBound(to: Float32.self)
            let qRow = confidenceBase.advanced(by: y * CVPixelBufferGetBytesPerRow(confidence)).assumingMemoryBound(to: UInt8.self)
            for x in (pixelX-2)...(pixelX+2) {
                let q = Int(qRow[x])
                let z = Double(zRow[x])
                guard q >= ARConfidenceLevel.medium.rawValue, z.isFinite, z > 0 else { continue }
                // ARKit depth is axial (z); use intrinsics to obtain camera-to-point range.
                let dx = ((Double(x)+0.5)*sx-cx)/fx
                let dy = ((Double(y)+0.5)*sy-cy)/fy
                let range = z * sqrt(1+dx*dx+dy*dy)
                guard (0.25...5).contains(range) else { continue }
                if q == ARConfidenceLevel.high.rawValue { high += 1 }
                values.append(range)
            }
        }
        values.sort()
        guard values.count >= 15 else { invalidate("Sin confianza suficiente o fuera de 0.25–5 m."); return }
        let median = values[values.count/2]
        let spread = values[values.count*4/5] - values[values.count/5]
        guard spread <= max(0.08, median*0.04) else {
            invalidate("Superficie irregular. Apunta a una zona plana de la bocina."); return
        }
        let p = frame.camera.transform.columns.3
        latest = Reading(meters: median, position: SIMD3<Float>(p.x,p.y,p.z), time: now)
        live.text = String(format: "≈ %.2f m", median)
        if let reference = a ?? b, let latest = latest, simd_distance(reference.position, latest.position) > 0.15 {
            quality.text = "Cambiaste de posición. Regresa al punto de escucha o reinicia."
        } else { quality.text = high >= 15 ? "Confianza alta · lectura orientativa" : "Confianza media · lectura orientativa" }
        updateControls()
    }

    private func invalidate(_ message: String) {
        latest = nil
        live.text = "— m"
        quality.text = message
        updateControls()
    }

    private func canCapture(relativeTo reference: Reading?) -> Bool {
        guard let latest = latest, ProcessInfo.processInfo.systemUptime - latest.time <= 0.5 else { return false }
        return reference.map { simd_distance($0.position, latest.position) <= 0.15 } ?? true
    }

    private func updateControls() {
        aLabel.text = a.map { String(format: "%.2f m", $0.meters) } ?? "—"
        bLabel.text = b.map { String(format: "%.2f m", $0.meters) } ?? "—"
        aButton.isEnabled = !interrupted && canCapture(relativeTo: b)
        bButton.isEnabled = !interrupted && canCapture(relativeTo: a)
        if let a = a, let b = b {
            apply.isEnabled = !interrupted && simd_distance(a.position, b.position) <= 0.15
        } else { apply.isEnabled = false }
    }

    @objc private func captureA() { guard canCapture(relativeTo: b) else { return }; a = latest; updateControls() }
    @objc private func captureB() { guard canCapture(relativeTo: a) else { return }; b = latest; updateControls() }
    @objc private func resetReadings() {
        a = nil; b = nil; latest = nil; live.text = "— m"; updateControls()
    }
    @objc private func commit() {
        guard !finished, !interrupted, let a = a, let b = b, simd_distance(a.position, b.position) <= 0.15 else { return }
        finish((a.meters, b.meters))
    }
    @objc private func cancel() { finish(nil) }
    private func finish(_ pair: (Double, Double)?) {
        guard !finished else { return }
        finished = true; timer?.invalidate(); preview.session.pause()
        onFinish?(pair); onFinish = nil
    }
}

private final class ReticleView: UIView {
    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        isAccessibilityElement = false
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }
    override func draw(_ rect: CGRect) {
        guard let c = UIGraphicsGetCurrentContext() else { return }
        c.setStrokeColor(UIColor.white.cgColor); c.setLineWidth(2)
        c.strokeEllipse(in: CGRect(x: 14, y: 14, width: 36, height: 36))
        for line in [(CGPoint(x:32,y:2),CGPoint(x:32,y:21)),(CGPoint(x:32,y:43),CGPoint(x:32,y:62)),(CGPoint(x:2,y:32),CGPoint(x:21,y:32)),(CGPoint(x:43,y:32),CGPoint(x:62,y:32))] {
            c.move(to: line.0); c.addLine(to: line.1); c.strokePath()
        }
    }
}
