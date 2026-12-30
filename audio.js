const KaraokeAudio = (() => {
  "use strict";

  let audioContext;
  let microphone;
  let player;
  let playbackRequest = 0;

  async function getAudioContext() {
    audioContext ??= new AudioContext();
    if (audioContext.state !== "running") await audioContext.resume();
    return audioContext;
  }

  function reverseBuffer(buffer) {
    const result = audioContext.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      result.copyToChannel(buffer.getChannelData(channel), channel);
      result.getChannelData(channel).reverse();
    }
    return result;
  }

  function sliceBuffer(buffer, start, end) {
    const result = audioContext.createBuffer(buffer.numberOfChannels, end - start, buffer.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      result.copyToChannel(buffer.getChannelData(channel).subarray(start, end), channel);
    }
    return result;
  }

  function splitBuffer(buffer, count) {
    return Array.from({ length: count }, (_, index) => {
      const start = Math.round(index * buffer.length / count);
      const end = Math.round((index + 1) * buffer.length / count);
      return sliceBuffer(buffer, start, end);
    });
  }

  function joinBuffers(buffers) {
    const channels = Math.max(...buffers.map((buffer) => buffer.numberOfChannels));
    const length = buffers.reduce((total, buffer) => total + buffer.length, 0);
    const result = audioContext.createBuffer(channels, length, buffers[0].sampleRate);
    let offset = 0;
    for (const buffer of buffers) {
      for (let channel = 0; channel < channels; channel++) {
        const source = buffer.numberOfChannels === 1 ? 0 : channel;
        if (source < buffer.numberOfChannels) result.copyToChannel(buffer.getChannelData(source), channel, offset);
      }
      offset += buffer.length;
    }
    return result;
  }

  function stopPlayback() {
    playbackRequest++;
    if (player) {
      player.onended = null;
      player.stop();
      player.disconnect();
      player = undefined;
    }
  }

  async function play(buffer, onEnded) {
    stopPlayback();
    const request = playbackRequest;
    try {
      const context = await getAudioContext();
      if (request !== playbackRequest) return false;
      player = context.createBufferSource();
      player.buffer = buffer;
      player.connect(context.destination);
      player.onended = () => {
        stopPlayback();
        onEnded();
      };
      player.start();
      return true;
    } catch (error) {
      if (request !== playbackRequest) return false;
      stopPlayback();
      throw error;
    }
  }

  function microphoneError(error) {
    switch (error.name) {
      case "NotAllowedError":
      case "SecurityError":
        return "Разрешите доступ к микрофону в настройках сайта и попробуйте снова.";
      case "NotFoundError":
        return "Микрофон не найден. Подключите микрофон и попробуйте снова.";
      case "NotReadableError":
        return "Микрофон недоступен. Проверьте подключение и доступ к нему.";
      case "UnsupportedError":
        return "Для записи откройте сайт в современном браузере через HTTPS или localhost.";
      default:
        return "Не удалось записать звук. Попробуйте ещё раз.";
    }
  }

  async function getMicrophone() {
    if (!microphone?.active) {
      microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    return microphone;
  }

  async function startRecording(takeSeconds, tick, finish) {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !window.AudioContext) {
      throw new DOMException("Recording unsupported", "UnsupportedError");
    }

    const context = await getAudioContext();
    const stream = await getMicrophone();
    const tracks = stream.getAudioTracks();
    const chunks = [];
    let recorder;
    let interval;
    let deadline;
    let completed = false;

    function cleanup() {
      clearInterval(interval);
      clearTimeout(deadline);
      tracks.forEach((track) => { track.enabled = false; });
    }

    function complete(buffer, message) {
      if (completed) return;
      completed = true;
      cleanup();
      finish(buffer, message);
    }

    try {
      tracks.forEach((track) => { track.enabled = true; });
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => complete(null, "Микрофон прервал запись. Попробуйте ещё раз.");
      recorder.onstop = async () => {
        if (completed) return;
        cleanup();
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          const decoded = await context.decodeAudioData(await blob.arrayBuffer());
          const length = Math.min(decoded.length, decoded.sampleRate * takeSeconds);
          complete(length === decoded.length ? decoded : sliceBuffer(decoded, 0, length));
        } catch {
          complete(null, "Запись не сохранилась. Попробуйте записать дубль ещё раз.");
        }
      };
      recorder.start();
      const started = performance.now();

      function stop() {
        if (recorder.state === "recording") recorder.stop();
      }

      tick(takeSeconds);
      interval = setInterval(() => {
        tick(Math.max(0, Math.ceil(takeSeconds - (performance.now() - started) / 1000)));
      }, 100);
      deadline = setTimeout(stop, takeSeconds * 1000);
      return { stop };
    } catch (error) {
      cleanup();
      throw error;
    }
  }

  return {
    hasMicrophone: () => !!microphone?.active,
    microphoneError,
    startRecording,
    play,
    stopPlayback,
    reverseBuffer,
    splitBuffer,
    joinBuffers
  };
})();
