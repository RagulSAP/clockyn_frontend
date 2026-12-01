import { modalClosed, modalOpened, openModalCount, waitForModalsToClose } from '../modalGate';

beforeEach(() => {
  jest.useFakeTimers();
  while (openModalCount() > 0) modalClosed(); // start every test with nothing open
  jest.advanceTimersByTime(10_000); // ...and with the last close long ago
});
afterEach(() => jest.useRealTimers());

const settled = async (p: Promise<void>) => {
  let done = false;
  void p.then(() => {
    done = true;
  });
  await jest.advanceTimersByTimeAsync(0);
  return () => done;
};

describe('waitForModalsToClose', () => {
  it('resolves at once when nothing was open recently', async () => {
    const isDone = await settled(waitForModalsToClose());
    expect(isDone()).toBe(true);
  });

  it('waits while a modal is open, then for the settle time after it closed', async () => {
    modalOpened();
    const isDone = await settled(waitForModalsToClose({ settleMs: 450 }));
    await jest.advanceTimersByTimeAsync(2000);
    expect(isDone()).toBe(false); // still open
    modalClosed();
    await jest.advanceTimersByTimeAsync(300);
    expect(isDone()).toBe(false); // closed, but UIKit may still be dismissing it
    await jest.advanceTimersByTimeAsync(300);
    expect(isDone()).toBe(true);
  });

  it('counts nested modals: it waits for the LAST one', async () => {
    modalOpened();
    modalOpened();
    const isDone = await settled(waitForModalsToClose({ settleMs: 100 }));
    modalClosed();
    await jest.advanceTimersByTimeAsync(1000);
    expect(isDone()).toBe(false);
    modalClosed();
    await jest.advanceTimersByTimeAsync(200);
    expect(isDone()).toBe(true);
  });

  it('gives up after the timeout so a forgotten modal can never block the picker for ever', async () => {
    modalOpened();
    const isDone = await settled(waitForModalsToClose({ timeoutMs: 1000 }));
    await jest.advanceTimersByTimeAsync(1100);
    expect(isDone()).toBe(true);
    modalClosed();
  });

  it('never goes below zero', () => {
    modalClosed();
    modalClosed();
    expect(openModalCount()).toBe(0);
  });
});
