import { ConnectionStates, type Connection } from 'mongoose';
import { DATABASE_PING_TIMEOUT_MS, HealthService } from './health.service';

function connectionWith(
  ping: () => Promise<unknown>,
  readyState = ConnectionStates.connected,
) {
  return {
    readyState,
    db: { admin: () => ({ ping }) },
  } as unknown as Connection;
}

describe('HealthService', () => {
  afterEach(() => jest.useRealTimers());

  it('est en bonne santé si la base répond au ping', async () => {
    const ping = jest.fn().mockResolvedValue({ ok: 1 });

    await expect(
      new HealthService(connectionWith(ping)).check(),
    ).resolves.toEqual({ status: 'up', database: 'up' });
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it.each([
    ConnectionStates.disconnected,
    ConnectionStates.connecting,
    ConnectionStates.disconnecting,
  ])(
    'est indisponible si la connexion n’est pas établie (état %i)',
    async (state) => {
      const ping = jest.fn();

      await expect(
        new HealthService(connectionWith(ping, state)).check(),
      ).resolves.toEqual({ status: 'down', database: 'down' });
      expect(ping).not.toHaveBeenCalled();
    },
  );

  it('est indisponible si la connexion n’a pas encore de base', async () => {
    const connection = {
      readyState: ConnectionStates.connected,
      db: undefined,
    } as unknown as Connection;

    await expect(new HealthService(connection).check()).resolves.toMatchObject({
      status: 'down',
    });
  });

  it('est indisponible si le ping échoue', async () => {
    const ping = jest.fn().mockRejectedValue(new Error('not primary'));

    await expect(
      new HealthService(connectionWith(ping)).check(),
    ).resolves.toEqual({ status: 'down', database: 'down' });
  });

  it('est indisponible si la base ne répond pas à temps', async () => {
    jest.useFakeTimers();
    const ping = () => new Promise(() => undefined);

    const report = new HealthService(connectionWith(ping)).check();
    await jest.advanceTimersByTimeAsync(DATABASE_PING_TIMEOUT_MS);

    await expect(report).resolves.toEqual({
      status: 'down',
      database: 'down',
    });
  });
});
