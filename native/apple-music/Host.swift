import Foundation
import AppKit
import ImageIO

struct HostError: Error { let message: String; var code: Int = 0 }
let input = FileHandle.standardInput
let output = FileHandle.standardOutput
let hostProtocol = 1
func musicApp() -> NSRunningApplication? {
    NSWorkspace.shared.runningApplications.first { $0.bundleIdentifier == "com.apple.Music" && !$0.isTerminated }
}
func requireApp(_ request: [String: Any]) throws -> NSRunningApplication {
    guard let app = musicApp(), let session = request["session"] as? Int, session == Int(app.processIdentifier) else {
        throw HostError(message: "Apple Music 앱 연결이 변경됐어요. 앱에서 재생한 뒤 다시 눌러 주세요.")
    }
    return app
}
func script(_ source: String) throws -> NSAppleEventDescriptor {
    guard let script = NSAppleScript(source: "with timeout of 5 seconds\n" + source + "\nend timeout") else {
        throw HostError(message: "Apple Music 제어 스크립트를 준비할 수 없어요.")
    }
    var details: NSDictionary?
    let value = script.executeAndReturnError(&details)
    if let details = details {
        let code = (details[NSAppleScript.errorNumber] as? NSNumber)?.intValue ?? 0
        throw HostError(message: code == -1743 ? "Mac 시스템 설정 → 개인정보 보호 및 보안 → 자동화에서 Sharflower Music Bridge(또는 Google Chrome)의 음악 제어를 허용한 뒤 다시 연결해 주세요." : "Apple Music 앱 응답을 확인할 수 없어요. 앱에서 음악을 재생해 주세요.", code: code)
    }
    return value
}
func readMusic() throws -> [String: Any] {
    let result = try script("""
    tell application id "com.apple.Music"
        set playbackState to player state as text
        if playbackState is "stopped" then return {playbackState, "", "", "", "0", "0", ""}
        set t to current track
        return {playbackState, name of t as text, artist of t as text, album of t as text, duration of t as text, player position as text, persistent ID of t as text}
    end tell
    """)
    func text(_ index: Int) -> String { String((result.atIndex(index)?.stringValue ?? "").prefix(500)) }
    func number(_ index: Int) -> Double { Double(text(index).replacingOccurrences(of: ",", with: ".")) ?? 0 }
    let state = text(1) == "playing" ? "playing" : "paused"
    return ["state": state, "title": text(2), "artist": text(3), "album": text(4), "duration": number(5), "position": number(6), "persistentId": text(7)]
}
// Read only the current track, and strip metadata when generating a small local thumbnail.
func readArtwork() throws -> [String: Any] {
    let reply = try script("""
    tell application id "com.apple.Music"
        set t to current track
        set identityFields to {persistent ID of t as text, name of t as text, artist of t as text, album of t as text}
        try
            set pictureBytes to raw data of artwork 1 of t
            return identityFields & {pictureBytes}
        on error
            return identityFields
        end try
    end tell
    """)
    guard let bytes = reply.atIndex(5)?.data, !bytes.isEmpty, bytes.count <= 20 * 1024 * 1024,
          let source = CGImageSourceCreateWithData(bytes as CFData, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 192
          ] as CFDictionary) else { return [:] }
    let jpeg = NSMutableData()
    guard let output = CGImageDestinationCreateWithData(jpeg, "public.jpeg" as CFString, 1, nil) else { return [:] }
    CGImageDestinationAddImage(output, image, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
    guard CGImageDestinationFinalize(output), jpeg.length <= 65536 else { return [:] }
    func text(_ index: Int) -> String { String((reply.atIndex(index)?.stringValue ?? "").prefix(500)) }
    return ["persistentId": text(1), "title": text(2), "artist": text(3), "album": text(4),
            "coverUrl": "data:image/jpeg;base64," + jpeg.base64EncodedString(options: [])]
}
func handle(_ request: [String: Any]) throws -> [String: Any] {
    guard let command = request["command"] as? String else { throw HostError(message: "잘못된 요청입니다.") }
    switch command {
    case "status":
        let app = musicApp()
        return ["protocol": hostProtocol, "artwork": true, "running": app != nil, "session": app.map { Int($0.processIdentifier) } ?? 0]
    case "artwork":
        _ = try requireApp(request)
        let value = try readArtwork()
        _ = try requireApp(request)
        return value
    case "read":
        _ = try requireApp(request)
        let value = try readMusic()
        _ = try requireApp(request)
        return value
    case "control":
        _ = try requireApp(request)
        let commands = ["play": "play", "pause": "pause", "previous": "previous track", "next": "next track"]
        guard let action = request["action"] as? String, let command = commands[action] else { throw HostError(message: "지원하지 않는 재생 제어입니다.") }
        // Only fixed commands are executed. Never interpolate song metadata or client-supplied script.
        _ = try script("tell application id \"com.apple.Music\" to " + command)
        let actual = try script("tell application id \"com.apple.Music\" to return player state as text")
        return ["state": actual.stringValue == "playing" ? "playing" : "paused"]
    case "focus":
        let app = try requireApp(request)
        guard app.activate(options: []) else { throw HostError(message: "Apple Music 앱을 앞으로 가져오지 못했어요.") }
        return ["focused": true]
    default: throw HostError(message: "지원하지 않는 요청입니다.")
    }
}
func readExact(_ length: Int) throws -> Data? {
    var data = Data()
    while data.count < length {
        guard let chunk = try input.read(upToCount: length - data.count), !chunk.isEmpty else {
            if data.isEmpty { return nil }
            throw HostError(message: "Incomplete native message")
        }
        data.append(chunk)
    }
    return data
}
func write(_ response: [String: Any]) throws {
    let data = try JSONSerialization.data(withJSONObject: response, options: [.sortedKeys])
    guard data.count <= 256 * 1024 else { throw HostError(message: "Native reply too large") }
    var length = UInt32(data.count).littleEndian
    try withUnsafeBytes(of: &length) { try output.write(contentsOf: Data($0)) }
    try output.write(contentsOf: data)
}
// Chrome validates allowed_origins before starting this host. Refuse malformed supplied origins as well.
if let origin = CommandLine.arguments.dropFirst().first,
   origin.range(of: "^chrome-extension://[a-p]{32}/$", options: .regularExpression) == nil { exit(1) }
do {
    while let header = try readExact(4) {
        let length = header.enumerated().reduce(UInt32(0)) { $0 | UInt32($1.element) << (8 * $1.offset) }
        guard length > 0, length <= 64 * 1024, let data = try readExact(Int(length)) else { exit(1) }
        try autoreleasepool {
            var id: String = ""
            do {
                guard let request = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let requestID = request["id"] as? String, requestID.count <= 100 else { throw HostError(message: "잘못된 요청입니다.") }
                id = requestID
                try write(["id": id, "ok": true, "data": try handle(request)])
            } catch let error as HostError {
                try write(["id": id, "ok": false, "error": error.message, "code": error.code])
            } catch {
                try write(["id": id, "ok": false, "error": "잘못된 보조 프로그램 요청입니다."])
            }
        }
    }
} catch { exit(1) }
