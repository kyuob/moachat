import Darwin
import Foundation

@MainActor
final class CoreBridge {
    private struct Failure: LocalizedError {
        let text: String
        var errorDescription: String? { text }
    }

    private struct Connection {
        let id: UUID
        let process: Process
        let input: FileHandle
    }

    private let writer = DispatchQueue(label: "dev.aicouncil.mac.bridge.stdin")
    private var connection: Connection?
    var onMessage: ((BridgeMessage) -> Void)?
    var onFailure: ((String) -> Void)?

    init() {
        _ = Darwin.signal(SIGPIPE, SIG_IGN)
    }

    deinit {
        if let connection {
            if connection.process.isRunning { connection.process.terminate() }
            writer.async { try? connection.input.close() }
        }
    }

    private func root() throws -> URL {
        let override = ProcessInfo.processInfo.environment["AI_COUNCIL_ROOT"]
        var directory = override.map { URL(fileURLWithPath: $0, isDirectory: true) } ?? Bundle.main.bundleURL
        let files = FileManager.default
        while true {
            if files.fileExists(atPath: directory.appendingPathComponent("src/cli.ts").path) {
                return directory
            }
            let parent = directory.deletingLastPathComponent()
            if override != nil || parent.path == directory.path || directory.path == "/" { break }
            directory = parent
        }
        throw Failure(text: "AI Council 코어를 찾을 수 없습니다. AI_COUNCIL_ROOT를 확인하세요.")
    }

    private func bun() throws -> URL {
        let files = FileManager.default
        let path = ProcessInfo.processInfo.environment["PATH"] ?? ""
        let candidates = [
            files.homeDirectoryForCurrentUser.appendingPathComponent(".bun/bin/bun").path,
            "/opt/homebrew/bin/bun",
        ] + path.split(separator: ":").map { String($0) + "/bun" }.filter { $0.hasPrefix("/") }
        guard let executable = candidates.first(where: { files.isExecutableFile(atPath: $0) }) else {
            throw Failure(text: "Bun을 찾을 수 없습니다. ~/.bun/bin 또는 PATH를 확인하세요.")
        }
        return URL(fileURLWithPath: executable)
    }

    private func start() throws -> Connection {
        let id = UUID()
        let process = Process()
        var environment = ProcessInfo.processInfo.environment.filter {
            ["HOME", "PATH", "LANG", "LC_ALL", "USER", "LOGNAME", "SHELL", "TERM", "TMPDIR", "AI_COUNCIL_DB"].contains($0.key)
                || $0.key.hasPrefix("XDG_")
        }
        let files = FileManager.default
        if let core = Bundle.main.url(forResource: "ai-council-core", withExtension: nil),
           files.isExecutableFile(atPath: core.path) {
            process.executableURL = core
            process.arguments = ["bridge"]
            if environment["AI_COUNCIL_DB"] == nil {
                let support = try files.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                            appropriateFor: nil, create: true)
                let directory = support.appendingPathComponent("AI Council", isDirectory: true)
                try files.createDirectory(at: directory, withIntermediateDirectories: true,
                                          attributes: [.posixPermissions: 0o700])
                environment["AI_COUNCIL_DB"] = directory.appendingPathComponent("ai-council.sqlite").path
            }
        } else {
            process.executableURL = try bun()
            process.currentDirectoryURL = try root()
            process.arguments = ["run", "src/cli.ts", "bridge"]
        }
        process.environment = environment

        let input = Pipe()
        let output = Pipe()
        let errors = Pipe()
        process.standardInput = input
        process.standardOutput = output
        process.standardError = errors
        do {
            try process.run()
        } catch {
            throw Failure(text: "Bun 브리지를 시작할 수 없습니다.")
        }

        let connection = Connection(id: id, process: process, input: input.fileHandleForWriting)
        self.connection = connection
        let stdout = output.fileHandleForReading
        let stderr = errors.fileHandleForReading

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            defer { try? stdout.close() }
            let decoder = JSONDecoder()
            var buffer = Data()
            do {
                while case let chunk = stdout.availableData, !chunk.isEmpty {
                    buffer.append(chunk)
                    while let newline = buffer.firstIndex(of: 10) {
                        let message = try decoder.decode(BridgeMessage.self, from: buffer.prefix(upTo: newline))
                        buffer.removeSubrange(...newline)
                        DispatchQueue.main.async { [weak self] in
                            guard let self, self.connection?.id == id else { return }
                            self.onMessage?(message)
                        }
                    }
                }
                DispatchQueue.main.async { [weak self] in
                    self?.failed(id, message: "Bun 브리지 연결이 종료되었습니다.")
                }
            } catch {
                DispatchQueue.main.async { [weak self] in
                    self?.failed(id, message: "Bun 브리지 응답을 읽을 수 없습니다.")
                }
            }
        }
        DispatchQueue.global(qos: .utility).async {
            // Drain diagnostics without forwarding process output that could contain credentials.
            defer { try? stderr.close() }
            while !stderr.availableData.isEmpty {}
        }
        return connection
    }

    private struct ActionRequest: Encodable {
        let id = UUID().uuidString
        let action: BridgeAction
    }

    func perform(_ action: BridgeAction) throws -> String {
        let request = ActionRequest(action: action)
        try send(request)
        return request.id
    }

    private struct HistoryChange: Encodable {
        let id = UUID().uuidString
        let action: String
        let threadId: String
        let title: String?
    }

    func renameThread(id: String, title: String) throws -> String {
        let request = HistoryChange(action: "rename_thread", threadId: id, title: title)
        try send(request)
        return request.id
    }

    func deleteThread(id: String) throws -> String {
        let request = HistoryChange(action: "delete_thread", threadId: id, title: nil)
        try send(request)
        return request.id
    }

    private struct MacAppAnswer: Encodable {
        let action = "mac_app_answer"
        let requestId: String
        let ok: Bool
        let text: String?
        let error: String?
    }

    func sendMacAppAnswer(requestId: String, ok: Bool, text: String?, error: String?) throws {
        guard connection != nil else { return }
        try send(MacAppAnswer(requestId: requestId, ok: ok, text: text, error: error))
    }

    func send(_ request: some Encodable) throws {
        var data = try JSONEncoder().encode(request)
        data.append(10)
        let current = try connection ?? start()
        let payload = data
        writer.async { [weak self] in
            do {
                try current.input.write(contentsOf: payload)
            } catch {
                DispatchQueue.main.async { [weak self] in
                    self?.failed(current.id, message: "Bun 브리지에 요청을 보낼 수 없습니다.")
                }
            }
        }
    }

    func stop() {
        guard let current = connection else { return }
        connection = nil
        if current.process.isRunning { current.process.terminate() }
        writer.async { try? current.input.close() }
    }

    private func failed(_ id: UUID, message: String) {
        guard connection?.id == id else { return }
        stop()
        onFailure?(message)
    }
}
