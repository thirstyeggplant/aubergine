import { DeviceName, PersonName, deviceStatus, readPairingCode, showPairingCode, type Device, type PairingCodeAnswer } from '@aubergine/shared';
import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { runCommand } from '../commands';
import { useApp, useWatching } from '../store';
import { WatchingNote } from '../Watching';
import { revokedHere } from '../linking/linking';
import { Badge, Button, EmptyState, ScreenHead, Segmented } from '../ui';
import { QrCode } from './QrCode';
import { countdownWords, deviceWords, devicesInOrder, signInAddress } from './words';

const NO_DEVICES: Device[] = [];

/**
 * Settings → Devices: the browsers on other devices that were signed in with a code, drawn from the state as it
 * follows the server; which of them is this browser is asked of the server when Settings opens. Each can be revoked,
 * after a question; revoking this browser's own signs it out, and the page then asks for a code.
 */
export function DevicesPart() {
  // A watcher's view of the state holds no device, and the list is the owner's to ask for: said in one sentence, nothing asked.
  return useWatching() ? (
    <section className="settings-devices" data-testid="settings-devices">
      <h3>Devices</h3>
      <WatchingNote what="adding, naming and revoking the devices of this server" testid="devices-watching" />
    </section>
  ) : (
    <OwnersDevices />
  );
}

function OwnersDevices() {
  const devices = useApp((s) => s.whole?.devices ?? NO_DEVICES);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  // Writing again who one device is for: the row's own field, nothing kept beyond it.
  const [naming, setNaming] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = Date.now();

  useEffect(() => {
    let gone = false;
    api.listDevices().then(
      (list) => !gone && setCurrentId(list.devices.find((d) => d.current)?.id ?? null),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, []);

  const revoke = async (device: Device): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      const { device: after } = await api.revokeDevice(device.id);
      if (after.revokedAt) useApp.getState().apply({ type: 'device.revoked', deviceId: device.id, at: after.revokedAt });
      setRevoking(null);
      // This page's own device at a linked server it shows: that is unlinking it, done there.
      if (device.id === currentId && useApp.getState().server !== null) return revokedHere();
      // This browser was the device: it is signed out, and the page asks for a code.
      if (device.id === currentId) useApp.setState({ phase: 'unauthorized', panel: null, addingDevice: false });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const named = naming !== null && (naming.text.trim() === '' || PersonName.safeParse(naming.text.trim()).success);
  const saveName = async (): Promise<void> => {
    if (naming === null || !named) return;
    setError(null);
    setBusy(true);
    try {
      const { device: after } = await api.setDevicePerson(naming.id, naming.text.trim() === '' ? null : naming.text.trim());
      useApp.getState().apply({ type: 'device.person', deviceId: after.id, person: after.person });
      setNaming(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const add = (
    <Button onClick={() => runCommand('devices.add')} data-testid="devices-add">
      Add a device
    </Button>
  );
  const list = devicesInOrder(devices, now);
  return (
    <section className="settings-devices" data-testid="settings-devices">
      <h3>Devices</h3>
      <p className="ui-meta">Browsers on other devices, yours or another person’s, signed in from an outside address with a code. Each can do everything you can here, whoever it is for.</p>
      {list.length === 0 ? (
        <EmptyState action={add} data-testid="devices-empty">
          No device has been added yet.
        </EmptyState>
      ) : (
        <>
          <ul className="device-list" data-testid="device-list">
            {list.map((device) => {
              const words = deviceWords(device, now, device.id === currentId);
              const active = deviceStatus(device, now) === 'active';
              return (
                <li key={device.id} className="device-row" data-testid="device-row" data-current={words.thisDevice || undefined}>
                  <div className="device-text">
                    <span className="device-name">{words.name}</span>
                    <span className="ui-meta">{[...(words.thisDevice ? ['This device'] : []), ...words.known].join(' · ')}</span>
                  </div>
                  {words.chip && <Badge>{words.chip}</Badge>}
                  {active && naming?.id === device.id && (
                    <form
                      className="device-confirm"
                      data-testid="device-for-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void saveName();
                      }}
                    >
                      <input
                        className="ui-field"
                        autoFocus
                        value={naming.text}
                        placeholder="Nobody is named"
                        maxLength={80}
                        aria-label={`Who ${device.name} is for`}
                        onChange={(e) => setNaming({ id: device.id, text: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key !== 'Escape') return;
                          e.stopPropagation();
                          setNaming(null);
                        }}
                        data-testid="device-for-field"
                      />
                      <Button type="submit" busy={busy} disabled={!named} data-testid="device-for-save">
                        Save
                      </Button>
                      <Button kind="quiet" onClick={() => setNaming(null)}>
                        Cancel
                      </Button>
                    </form>
                  )}
                  {active && naming?.id !== device.id && revoking !== device.id && (
                    <Button kind="quiet" onClick={() => setNaming({ id: device.id, text: device.person ?? '' })} aria-label={`Who ${device.name} is for`} data-testid="device-for">
                      For…
                    </Button>
                  )}
                  {active &&
                    naming?.id !== device.id &&
                    (revoking === device.id ? (
                      <span className="device-confirm" data-testid="device-confirm">
                        <span>{words.thisDevice ? 'This browser is signed out at once.' : 'It is signed out at once.'}</span>
                        <Button kind="danger" busy={busy} onClick={() => void revoke(device)} data-testid="device-revoke-confirm">
                          Revoke
                        </Button>
                        <Button kind="quiet" onClick={() => setRevoking(null)}>
                          Keep
                        </Button>
                      </span>
                    ) : (
                      <Button kind="quiet" onClick={() => setRevoking(device.id)} aria-label={`Revoke ${device.name}`} data-testid="device-revoke">
                        Revoke…
                      </Button>
                    ))}
                </li>
              );
            })}
          </ul>
          <p className="device-add">{add}</p>
        </>
      )}
      {error && <p className="dialog-error">{error}</p>}
    </section>
  );
}

/** Adding a device: a question about one thing that ends with a decision, so a dialog. The code is in it and nowhere else. */
export function AddDeviceDialog() {
  const open = useApp((s) => s.addingDevice);
  if (!open) return null;
  return <AddDevice close={() => useApp.getState().addDevice(false)} />;
}

function AddDevice({ close }: { close: () => void }) {
  const [name, setName] = useState('Phone');
  const [person, setPerson] = useState('');
  const [role, setRole] = useState<'owner' | 'watcher'>('owner');
  /** The projects a watcher is limited to. None chosen: every project. */
  const [only, setOnly] = useState<readonly string[]>([]);
  const projects = useApp((s) => s.whole?.projects) ?? [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The code and where it is used. Held here only: dropped when the dialog closes or the code runs out. */
  const [made, setMade] = useState<PairingCodeAnswer | null>(null);
  const [ranOut, setRanOut] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const valid = DeviceName.safeParse(name.trim()).success && (person.trim() === '' || PersonName.safeParse(person.trim()).success);

  useEffect(() => field.current?.focus(), []);
  // Once a second while a code is shown; a timer, so it goes on in a tab that is not showing.
  useEffect(() => {
    if (!made) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [made]);
  const left = made ? countdownWords(made.expiresAt, now) : null;
  useEffect(() => {
    if (!left?.over) return;
    setMade(null);
    setRanOut(true);
  }, [left?.over]);

  const ask = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setRanOut(false);
    try {
      const answer = await api.makePairingCode(name.trim(), person.trim() === '' ? null : person.trim(), role === 'watcher', only);
      setNow(Date.now());
      setMade(answer);
      // The form it was typed in is gone: the dialog keeps the keyboard, so that Escape still closes it.
      window.setTimeout(() => box.current?.focus(), 0);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="dialog sheet add-device" role="dialog" data-part="dialog" aria-label="Add a device" tabIndex={-1} ref={box} data-testid="add-device-dialog">
        <ScreenHead title="Add a device" onClose={close} closeTestid="add-device-close" />
        {error ? (
          <p className="dialog-error" role="alert" data-testid="add-device-error">
            {error}
          </p>
        ) : made ? (
          <div className="add-device-code" data-testid="add-device-made">
            <p>On the other device, scan the code or open the address, then type this code if it is asked for:</p>
            <p className="device-code" data-testid="device-code">
              {/* The server sends it as it is shown; drawn the same whichever way it came. */}
              {showPairingCode(readPairingCode(made.code) ?? made.code)}
            </p>
            <p className="ui-meta" role="timer" data-testid="device-code-left">
              {left?.words}
            </p>
            {made.addresses.map((address) => {
              const where = signInAddress(address, made.code);
              return (
                <div key={address} className="add-device-address" data-testid="device-address">
                  <QrCode text={where} label="QR code of the sign-in address" testid="device-qr" />
                  <code className="add-device-text" data-testid="device-address-text">
                    {where}
                  </code>
                </div>
              );
            })}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && !busy) void ask();
            }}
          >
            {ranOut && (
              <p data-testid="device-code-over">This code has run out.</p>
            )}
            <p>A code works once, for a few minutes, from an outside address of this server. The device it signs in can do everything you can.</p>
            <label className="wf-field">
              <span>What the device is called</span>
              <input className="ui-field" ref={field} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-testid="add-device-name" />
            </label>
            <label className="wf-field">
              <span>Who it is for, if not you</span>
              <input className="ui-field" value={person} placeholder="Nobody is named" maxLength={80} onChange={(e) => setPerson(e.target.value)} data-testid="add-device-person" />
            </label>
            <p className="ui-meta">A name here says whose device did something, in this list and in Activity. It limits nothing.</p>
            <div className="wf-field">
              <span id="add-device-role">What it may do</span>
              <Segmented
                label="What it may do"
                value={role}
                onChange={setRole}
                options={[
                  { value: 'owner', label: 'Everything', testid: 'add-device-owner' },
                  { value: 'watcher', label: 'Look only', testid: 'add-device-watcher' },
                ]}
              />
            </div>
            <p className="ui-meta" data-testid="add-device-role-says">
              {role === 'watcher'
                ? `A watcher sees ${only.length === 0 ? 'every canvas and project' : 'the projects ticked below and what is shared with every project'}, and what every terminal ${only.length === 0 ? '' : 'there '}shows unless the terminal is people only. It can type nothing, start nothing and change nothing.`
                : 'Whoever signs in with the code is the owner here, with a shell on this computer.'}
            </p>
            {role === 'watcher' && projects.length > 1 && (
              <fieldset className="add-device-projects" data-testid="add-device-projects">
                <legend>Which projects it sees</legend>
                <p className="ui-meta">None ticked: every project, and those made later.</p>
                {projects.map((project) => (
                  <label className="ui-check" key={project.id}>
                    <input type="checkbox" checked={only.includes(project.id)} onChange={(e) => setOnly(e.target.checked ? [...only, project.id] : only.filter((id) => id !== project.id))} />
                    <span>{project.name}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="dialog-actions">
              <Button kind="primary" type="submit" busy={busy} disabled={!valid} data-testid="add-device-go">
                {ranOut ? 'Make another code' : 'Make a code'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
