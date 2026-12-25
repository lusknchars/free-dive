let microphone,
  audioContext,
  deviceRun = 0
const stopTracks = (s) => s?.getTracks().forEach((t) => t.stop())

export function endMic() {
  deviceRun++
  stopTracks(microphone)
  microphone = null
  if (audioContext) audioContext.close().catch(() => {})
  audioContext = null
}
/** `onLevel` gets how loud each 10 ms of sound is, from 0 to 1. */
export async function openMic(rate, onLevel) {
  const run = ++deviceRun
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  })
  if (run !== deviceRun) {
    stopTracks(stream)
    return
  }
  microphone = stream
  const context = (audioContext = new AudioContext({ sampleRate: rate }))
  await context.audioWorklet.addModule(new URL('./audio-worklet.js', import.meta.url))
  if (run !== deviceRun) return
  const source = context.createMediaStreamSource(stream)
  // Nothing goes on to the speakers, not even silence. After 30 seconds of silence Chromium would
  // turn them off and go on with a timer, and on a busy computer that loses a part of the sound.
  const processor = new AudioWorkletNode(context, 'microphone', { numberOfOutputs: 1, channelCount: 1 })
  processor.port.onmessage = ({ data }) => {
    if (run !== deviceRun) return
    window.sky.audio(data)
    onLevel?.(Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length))
  }
  stream.getAudioTracks()[0].onended = () => window.sky.call('mic', false)
  source.connect(processor)
  await context.resume()
  return true
}
