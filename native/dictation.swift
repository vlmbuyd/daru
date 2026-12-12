// daru-dictation: live speech-to-text with the Mac's own recognizer.
// Usage: daru-dictation <locale> <audio.wav>
// Writes JSON lines to stdout: ready, level, partial, final, error, done.
// Reads "stop" or "cancel" lines from stdin. The recording is also saved as
// 16 kHz mono WAV so the app can ask ChatGPT for a cleaner transcript.
import AVFoundation
import Foundation
import Speech

setvbuf(stdout, nil, _IOLBF, 0)
let out = DispatchQueue(label: "daru.dictation.out")
func emit(_ object: [String: Any]) {
  out.sync {
    guard let data = try? JSONSerialization.data(withJSONObject: object), let line = String(data: data, encoding: .utf8) else { return }
    print(line)
    fflush(stdout)
  }
}
func fail(_ message: String) -> Never {
  emit(["type": "error", "message": message])
  emit(["type": "done", "text": ""])
  exit(1)
}

let arguments = CommandLine.arguments
let localeId = arguments.count > 1 ? arguments[1] : "ko-KR"
let audioURL = arguments.count > 2 ? URL(fileURLWithPath: arguments[2]) : nil

final class Session {
  let recognizer: SFSpeechRecognizer
  var request = SFSpeechAudioBufferRecognitionRequest()
  let recognitionLock = NSLock()
  var sequence = 0
  var stopping = false
  let engine = AVAudioEngine()
  let io = DispatchQueue(label: "daru.dictation.io")
  var task: SFSpeechRecognitionTask?
  var file: AVAudioFile?
  var converter: AVAudioConverter?
  var fileFormat: AVAudioFormat?
  var text = ""
  var finished = false
  var lastLevel = Date.distantPast
  var onDevice = false

  init(recognizer: SFSpeechRecognizer) { self.recognizer = recognizer }

  func start() {
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { fail("마이크를 찾지 못했어요.") }

    if let url = audioURL, let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true) {
      fileFormat = target
      converter = AVAudioConverter(from: format, to: target)
      file = try? AVAudioFile(forWriting: url, settings: target.settings, commonFormat: .pcmFormatInt16, interleaved: true)
    }

    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      guard let self else { return }
      self.recognitionLock.lock()
      self.request.append(buffer)
      self.recognitionLock.unlock()
      self.level(buffer)
      self.io.async { self.write(buffer) }
    }

    beginRecognition()
    engine.prepare()
    do { try engine.start() } catch { fail("마이크를 켜지 못했어요.") }
    emit(["type": "ready", "onDevice": onDevice])
  }

  // Speech can finish an utterance without the user stopping the microphone.
  // Keep one recording and give each recognition request its own time origin.
  func beginRecognition() {
    sequence += 1
    let number = sequence
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    if #available(macOS 13, *) { request.addsPunctuation = true }
    if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true; onDevice = true }
    request.taskHint = .dictation

    recognitionLock.lock()
    self.request = request
    recognitionLock.unlock()
    task = recognizer.recognitionTask(with: request) { [weak self] result, error in
      guard let self, self.sequence == number, !self.finished else { return }
      if let result {
        let transcription = result.bestTranscription
        self.text = transcription.formattedString
        let segments = transcription.segments.map {
          ["start": $0.timestamp, "end": $0.timestamp + $0.duration, "offset": Double($0.substringRange.location)]
        }
        emit(["type": result.isFinal ? "final" : "partial", "text": self.text,
              "sequence": number, "segments": segments, "complete": result.speechRecognitionMetadata != nil])
      }
      if self.stopping {
        if result?.isFinal == true || error != nil { self.finish() }
      } else if result?.isFinal == true {
        self.beginRecognition()
      } else if error != nil {
        emit(["type": "error", "message": "음성 인식이 멈췄어요. 여기까지 받아쓴 내용을 확인해 주세요."])
        self.finish()
      }
    }
  }

  func level(_ buffer: AVAudioPCMBuffer) {
    guard Date().timeIntervalSince(lastLevel) > 0.06, let data = buffer.floatChannelData?[0] else { return }
    lastLevel = Date()
    let n = Int(buffer.frameLength)
    var sum: Float = 0
    for i in 0..<n { sum += data[i] * data[i] }
    let rms = sqrt(sum / Float(max(n, 1)))
    let db = 20 * log10(max(rms, 0.000_01))
    emit(["type": "level", "value": Double(max(0, min(1, (db + 55) / 45)))])
  }

  func write(_ buffer: AVAudioPCMBuffer) {
    guard let file, let converter, let fileFormat else { return }
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * fileFormat.sampleRate / buffer.format.sampleRate) + 32
    guard let converted = AVAudioPCMBuffer(pcmFormat: fileFormat, frameCapacity: capacity) else { return }
    var given = false
    var error: NSError?
    converter.convert(to: converted, error: &error) { _, status in
      if given { status.pointee = .noDataNow; return nil }
      given = true
      status.pointee = .haveData
      return buffer
    }
    if error == nil, converted.frameLength > 0 { try? file.write(from: converted) }
  }

  /** Stops listening; the recognizer then sends its final result. */
  func stop() {
    guard !stopping else { return }
    stopping = true
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    request.endAudio()
    DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { self.finish() }
  }

  func cancel() {
    if !stopping { engine.stop(); engine.inputNode.removeTap(onBus: 0) }
    stopping = true
    sequence += 1
    task?.cancel()
    text = ""
    finish(keepAudio: false)
  }

  func finish(keepAudio: Bool = true) {
    DispatchQueue.main.async {
      if self.finished { return }
      self.finished = true
      if self.engine.isRunning { self.engine.stop(); self.engine.inputNode.removeTap(onBus: 0) }
      self.io.sync { self.file = nil }
      var done: [String: Any] = ["type": "done", "text": self.text]
      if keepAudio, let url = audioURL { done["audio"] = url.path }
      emit(done)
      exit(0)
    }
  }
}

guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeId)) else { fail("이 언어는 받아쓰기를 지원하지 않아요.") }

var session: Session?
func beginListening() {
  DispatchQueue.main.async {
    guard recognizer.isAvailable else { fail("지금은 음성 인식을 쓸 수 없어요. 인터넷 연결을 확인해 주세요.") }
    let s = Session(recognizer: recognizer)
    session = s
    s.start()
  }
}
func microphonePermission() {
  switch AVCaptureDevice.authorizationStatus(for: .audio) {
  case .authorized: beginListening()
  case .notDetermined:
    AVCaptureDevice.requestAccess(for: .audio) { granted in
      guard granted else { fail("마이크 권한이 꺼져 있어요. 시스템 설정 > 개인정보 보호 및 보안 > 마이크에서 다루를 켜 주세요.") }
      beginListening()
    }
  default: fail("마이크 권한이 꺼져 있어요. 시스템 설정 > 개인정보 보호 및 보안 > 마이크에서 다루를 켜 주세요.")
  }
}
switch SFSpeechRecognizer.authorizationStatus() {
case .authorized: microphonePermission()
case .notDetermined:
  SFSpeechRecognizer.requestAuthorization { status in
    guard status == .authorized else { fail("음성 인식 권한이 꺼져 있어요. 시스템 설정 > 개인정보 보호 및 보안 > 음성 인식에서 다루를 켜 주세요.") }
    microphonePermission()
  }
default: fail("음성 인식 권한이 꺼져 있어요. 시스템 설정 > 개인정보 보호 및 보안 > 음성 인식에서 다루를 켜 주세요.")
}

Thread {
  while let line = readLine() {
    let command = line.trimmingCharacters(in: .whitespaces)
    DispatchQueue.main.async {
      if command == "stop" { session?.stop() }
      if command == "cancel" { if let s = session { s.cancel() } else { exit(0) } }
    }
  }
  // The app went away: stop quietly.
  DispatchQueue.main.async { if let s = session { s.cancel() } else { exit(0) } }
}.start()

// Never listen for more than 5 minutes.
DispatchQueue.main.asyncAfter(deadline: .now() + 300) { session?.stop() }
RunLoop.main.run()
