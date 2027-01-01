// AudioWorklet: 마이크 샘플을 그대로 메인 스레드로 넘긴다.
registerProcessor('recorder', class extends AudioWorkletProcessor {
  process([input]) {
    if (input[0]) this.port.postMessage(input[0].slice());
    return true;
  }
});
