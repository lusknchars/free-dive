// Makes the sound device whose name has the given word the one for the microphone and the speakers.
import CoreAudio
import Foundation

func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(
    mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}
let system = AudioObjectID(kAudioObjectSystemObject)

func devices() -> [AudioDeviceID] {
  var at = address(kAudioHardwarePropertyDevices)
  var size: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(system, &at, 0, nil, &size) == noErr else { return [] }
  var all = [AudioDeviceID](repeating: 0, count: Int(size) / MemoryLayout<AudioDeviceID>.size)
  guard AudioObjectGetPropertyData(system, &at, 0, nil, &size, &all) == noErr else { return [] }
  return all
}
func name(_ device: AudioDeviceID) -> String {
  var at = address(kAudioObjectPropertyName)
  var text: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  guard AudioObjectGetPropertyData(device, &at, 0, nil, &size, &text) == noErr, let text else { return "?" }
  return text.takeRetainedValue() as String
}

let word = CommandLine.arguments.dropFirst().first ?? ""
var chosen: AudioDeviceID?
for _ in 1...20 {
  chosen = devices().first { name($0).contains(word) }
  if chosen != nil { break }
  Thread.sleep(forTimeInterval: 1)
}
for one in devices() { print("device \(one): \(name(one))") }
guard var device = chosen, !word.isEmpty else {
  print("no such device")
  exit(1)
}
for (what, selector) in [
  ("microphone", kAudioHardwarePropertyDefaultInputDevice), ("speakers", kAudioHardwarePropertyDefaultOutputDevice),
  ("system sounds", kAudioHardwarePropertyDefaultSystemOutputDevice),
] {
  var at = address(selector)
  let result = AudioObjectSetPropertyData(system, &at, 0, nil, UInt32(MemoryLayout<AudioDeviceID>.size), &device)
  var now: AudioDeviceID = 0
  var size = UInt32(MemoryLayout<AudioDeviceID>.size)
  AudioObjectGetPropertyData(system, &at, 0, nil, &size, &now)
  print("\(what): \(name(now)) (\(result))")
}
