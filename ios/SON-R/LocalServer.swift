import Foundation
import Network

/// Serves only the bundled app, on loopback. No internet connection or external server.
final class LocalServer {
    static let port: UInt16 = 18765
    static let origin = URL(string: "http://127.0.0.1:\(port)/")!
    private let queue = DispatchQueue(label: "sonr.loopback")
    private var listener: NWListener?
    private let root: URL
    private let files: [String: (String, String)] = [
        "/": ("index.html", "text/html; charset=utf-8"),
        "/index.html": ("index.html", "text/html; charset=utf-8"),
        "/audio.html": ("audio.html", "text/html; charset=utf-8"),
        "/app.js": ("app.js", "text/javascript; charset=utf-8"),
        "/feedback-ui.js": ("feedback-ui.js", "text/javascript; charset=utf-8"),
        "/feedback-worklet.js": ("feedback-worklet.js", "text/javascript; charset=utf-8"),
        "/feedback-core.mjs": ("feedback-core.mjs", "text/javascript; charset=utf-8"),
        "/drumtune/": ("drumtune/index.html", "text/html; charset=utf-8"),
        "/drumtune/index.html": ("drumtune/index.html", "text/html; charset=utf-8"),
        "/manifest.webmanifest": ("manifest.webmanifest", "application/manifest+json"),
        "/icon-192.png": ("icon-192.png", "image/png"),
        "/icon-512.png": ("icon-512.png", "image/png")
    ]

    init(root: URL) { self.root = root }

    func start(completion: @escaping (Result<Void, Error>) -> Void) throws {
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: Self.port)!)
        let listener = try NWListener(using: parameters)
        self.listener = listener
        var reported = false
        listener.stateUpdateHandler = { state in
            guard !reported else { return }
            switch state {
            case .ready:
                reported = true
                DispatchQueue.main.async { completion(.success(())) }
            case .failed(let error), .waiting(let error):
                reported = true
                listener.cancel()
                DispatchQueue.main.async { completion(.failure(error)) }
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            guard let self = self else { connection.cancel(); return }
            connection.start(queue: self.queue)
            self.receive(connection, buffer: Data())
            self.queue.asyncAfter(deadline: .now() + 10) { connection.cancel() }
        }
        listener.start(queue: queue)
    }

    private func receive(_ connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 8192) { [weak self] data, _, done, error in
            guard let self = self, error == nil else { connection.cancel(); return }
            var all = buffer
            if let data = data { all.append(data) }
            guard all.count <= 32768 else { connection.cancel(); return }
            if let end = all.range(of: Data("\r\n\r\n".utf8)) {
                guard let header = String(data: all[..<end.lowerBound], encoding: .utf8) else { connection.cancel(); return }
                self.respond(connection, header: header)
            } else if !done {
                self.receive(connection, buffer: all)
            } else { connection.cancel() }
        }
    }

    private func respond(_ connection: NWConnection, header: String) {
        let lines = header.components(separatedBy: "\r\n")
        let parts = lines.first?.split(separator: " ") ?? []
        let host = lines.dropFirst().first { $0.lowercased().hasPrefix("host:") }?
            .dropFirst(5).trimmingCharacters(in: .whitespaces)
        guard parts.count == 3, parts[0] == "GET", host == "127.0.0.1:\(Self.port)" else {
            send(connection, status: "400 Bad Request", type: "text/plain", body: Data()); return
        }
        let path = String(parts[1]).components(separatedBy: "?")[0]
        guard let file = files[path], let data = try? Data(contentsOf: root.appendingPathComponent(file.0)) else {
            send(connection, status: "404 Not Found", type: "text/plain", body: Data()); return
        }
        send(connection, status: "200 OK", type: file.1, body: data)
    }

    private func send(_ connection: NWConnection, status: String, type: String, body: Data) {
        let header = "HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
        var data = Data(header.utf8)
        data.append(body)
        connection.send(content: data, completion: .contentProcessed { _ in connection.cancel() })
    }

    deinit { listener?.cancel() }
}
