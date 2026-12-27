import { spawn } from 'child_process';

export function createSshTunnelManager() {
  let sshProc = null;
  let sshState = {
    connected: false,
    host: '',
    user: '',
    localPort: 11434,
    remotePort: 11434,
    log: '',
  };

  function getStatus() {
    return sshState;
  }

  function connect({
    host,
    user = 'root',
    port = 22,
    localPort = 11434,
    remotePort = 11434,
    keyPath = '',
  } = {}) {
    if (!host) {
      return { status: 400, error: 'SSH host is required' };
    }
    if (sshProc && !sshProc.killed) {
      sshProc.kill();
      sshProc = null;
    }
    const args = [
      '-N',
      '-o',
      'StrictHostKeyChecking=no',
      '-p',
      String(port),
      '-L',
      `${localPort}:127.0.0.1:${remotePort}`,
    ];
    if (keyPath) args.push('-i', keyPath);
    args.push(`${user}@${host}`);

    sshState = {
      connected: true,
      host,
      user,
      localPort,
      remotePort,
      log: `Connecting: ssh ${args.join(' ')}`,
    };
    sshProc = spawn('ssh', args, { windowsHide: true, stdio: 'pipe' });
    sshProc.stderr?.on('data', (d) => {
      sshState.log = d.toString().trim().slice(-200);
    });
    sshProc.on('error', (err) => {
      sshState = { ...sshState, connected: false, log: `SSH error: ${err.message}` };
      sshProc = null;
    });
    sshProc.on('close', (code) => {
      sshState = { ...sshState, connected: false, log: `SSH exited (code ${code})` };
      sshProc = null;
    });
    return { ok: true, state: sshState };
  }

  function disconnect() {
    if (sshProc && !sshProc.killed) {
      sshProc.kill();
      sshProc = null;
    }
    sshState = { ...sshState, connected: false, log: 'Disconnected' };
    return { ok: true, state: sshState };
  }

  return { getStatus, connect, disconnect };
}
