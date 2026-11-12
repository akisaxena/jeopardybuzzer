function createWsClient({ role, onState, onBuzzRejected }) {
  let ws;
  let reconnectTimer;
  let sessionId;

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${protocol}://${location.host}/ws?role=${role}`);

    ws.addEventListener('open', () => {
      clearTimeout(reconnectTimer);
      document.dispatchEvent(new CustomEvent('ws-connected'));
    });

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'state_update') {
        sessionId = msg.state.sessionId;
        onState(msg.state);
      }
      if (msg.type === 'buzz_rejected' && onBuzzRejected) onBuzzRejected(msg.reason);
      if (msg.type === 'action_error') {
        document.dispatchEvent(new CustomEvent('action-error', { detail: msg.message }));
      }
    });

    ws.addEventListener('close', () => {
      document.dispatchEvent(new CustomEvent('ws-disconnected'));
      reconnectTimer = setTimeout(connect, 1500);
    });

    ws.addEventListener('error', () => ws.close());
  }

  function send(type, payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, sessionId, ...(payload || {}) }));
      return true;
    }
    document.dispatchEvent(new CustomEvent('action-error', { detail: 'Disconnected. Reconnect, then try again. No action was queued.' }));
    return false;
  }

  connect();
  return { send, isConnected: () => ws?.readyState === WebSocket.OPEN };
}
