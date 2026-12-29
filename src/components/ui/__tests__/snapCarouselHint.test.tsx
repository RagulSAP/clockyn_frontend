import React from 'react';
import { AccessibilityInfo, ScrollView, Text as RNText } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { SnapCarousel, resetSnapCarouselHints } from '@/components/ui/motion/SnapCarousel';
import { renderThemed } from '../testing/testUtils';

/**
 * The metric cards used to advance on a timer, round and round. They now give one hint that there is more on the right: move through every
 * item until the last one is in view, hold, slide back to the start, and stay still. These tests pin that behaviour: exactly one pass and
 * one return, never again, and never against the user.
 */
const DATA = ['a', 'b', 'c', 'd'];
const STEP = 100 + 14;
const PASS = [STEP, 2 * STEP, 3 * STEP];                         // the four items: b, c and d each come into view in turn

function Carousel({ hintKey = 'test-rings', ...rest }: { hintKey?: string; hintDelay?: number; hintStep?: number; hintHold?: number; hintStyle?: 'steps' | 'sweep'; hintDuration?: number; hintEnabled?: boolean }) {
  return (
    <SnapCarousel
      testID="car"
      data={DATA}
      keyExtractor={(d) => d}
      itemWidth={100}
      accent="#000"
      dotLabel={(d) => `Show ${d}`}
      hintKey={hintKey}
      renderItem={(d) => <RNText>{d}</RNText>}
      {...rest}
    />
  );
}

/** React Native's jest mock of ScrollView keeps one shared jest.fn for scrollTo: it records every programmatic scroll. */
const scrollToMock = (ScrollView as unknown as { prototype: { scrollTo: jest.Mock } }).prototype.scrollTo;
const layoutView = (testID: string) => screen.getByTestId(`${testID}-viewport`);
const scrollerHost = (testID: string) => screen.getByTestId(`${testID}-scroller`);
const layout = { nativeEvent: { layout: { width: 320, height: 120, x: 0, y: 0 } } };

/** Mount the carousel and tell it how wide it is, as the first layout pass would. */
async function mount(props: Parameters<typeof Carousel>[0] = {}) {
  const view = await renderThemed(<Carousel {...props} />);
  await fireEvent(layoutView('car'), 'layout', layout);
  return { view, scrollTo: scrollToMock };
}
const targets = (scrollTo: jest.Mock) => scrollTo.mock.calls.map((c) => (c[0] as { x: number }).x);
const wait = async (ms: number) => { await act(async () => { jest.advanceTimersByTime(ms); }); };

beforeEach(() => {
  jest.useFakeTimers();
  scrollToMock.mockClear();
  resetSnapCarouselHints();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('SnapCarousel one-time hint', () => {
  it('moves through every item to the last one, then back to the start, once, and never again', async () => {
    const { scrollTo } = await mount();
    await wait(800);
    expect(scrollTo).not.toHaveBeenCalled();                       // it waits a moment first
    await wait(200);                                               // 1000 ms (the second item came at 900)
    expect(targets(scrollTo)).toEqual([STEP]);
    await wait(650);                                               // 1650 ms (the third came at 1550)
    expect(targets(scrollTo)).toEqual([STEP, 2 * STEP]);
    await wait(650);                                               // 2300 ms (the last one came into view at 2200)
    expect(targets(scrollTo)).toEqual(PASS);
    await wait(900);                                               // 3200 ms: still holding on the last item
    expect(targets(scrollTo)).toEqual(PASS);
    await wait(100);                                               // 3300 ms: back to the start
    expect(targets(scrollTo)).toEqual([...PASS, 0]);
    await wait(60000);                                             // a minute later: nothing more, no loop
    expect(targets(scrollTo)).toEqual([...PASS, 0]);
    expect(scrollTo.mock.calls.every((c) => (c[0] as { animated: boolean }).animated)).toBe(true);
  });

  it('the pace and the hold can be set', async () => {
    const { scrollTo } = await mount({ hintDelay: 100, hintStep: 200, hintHold: 300 });
    await wait(500);                                               // 100, 300, 500: all three items
    expect(targets(scrollTo)).toEqual(PASS);
    await wait(300);                                               // 800: back
    expect(targets(scrollTo)).toEqual([...PASS, 0]);
  });

  it('does not repeat when the same screen is opened again in the same app session, and does for another key', async () => {
    const first = await mount();
    await wait(3400);
    expect(targets(first.scrollTo)).toEqual([...PASS, 0]);
    await first.view.unmount();
    scrollToMock.mockClear();
    const again = await mount();
    await wait(5000);
    expect(again.scrollTo).not.toHaveBeenCalled();
    await again.view.unmount();
    scrollToMock.mockClear();
    const other = await mount({ hintKey: 'another-list' });
    await wait(3400);
    expect(targets(other.scrollTo)).toEqual([...PASS, 0]);
  });

  it('stops the moment the person touches the list: no more cards, no slide back against their finger', async () => {
    const { scrollTo } = await mount();
    await wait(1600);                                              // the second and the third item are shown
    expect(targets(scrollTo)).toEqual([STEP, 2 * STEP]);
    await fireEvent(screen.getByTestId('car'), 'touchStart');
    await wait(8000);
    expect(targets(scrollTo)).toEqual([STEP, 2 * STEP]);            // the person is in charge now
  });

  it('a touch before the nudge cancels it altogether', async () => {
    const { scrollTo } = await mount();
    await fireEvent(screen.getByTestId('car'), 'touchStart');
    await wait(5000);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('starting to drag the list cancels the rest of the pass and the slide back', async () => {
    const { scrollTo } = await mount();
    await wait(950);
    await fireEvent(scrollerHost('car'), 'scrollBeginDrag');
    await wait(8000);
    expect(targets(scrollTo)).toEqual([STEP]);
  });

  it('a list that changes size while the hint is running still gets its slide back', async () => {
    const { scrollTo } = await mount();
    await wait(2300);                                              // the last item is in view
    await fireEvent(layoutView('car'), 'layout', { nativeEvent: { layout: { width: 330, height: 120, x: 0, y: 0 } } });
    await wait(1100);
    expect(targets(scrollTo)).toEqual([...PASS, 0]);
  });

  it('is skipped when the system asks for reduced motion', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const { scrollTo } = await mount();
    await wait(5000);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('is skipped with a single item (nothing to the right), and without a hintKey (other carousels do not move on their own)', async () => {
    const one = await renderThemed(
      <SnapCarousel testID="one" data={['a']} keyExtractor={(d) => d} itemWidth={100} accent="#000" dotLabel={(d) => d} hintKey="single" renderItem={(d) => <RNText>{d}</RNText>} />,
    );
    await fireEvent(layoutView('one'), 'layout', layout);
    await wait(5000);
    expect(scrollToMock).not.toHaveBeenCalled();
    await one.unmount();
    const plain = await renderThemed(
      <SnapCarousel testID="plain" data={DATA} keyExtractor={(d) => d} itemWidth={100} accent="#000" dotLabel={(d) => d} renderItem={(d) => <RNText>{d}</RNText>} />,
    );
    await fireEvent(layoutView('plain'), 'layout', layout);
    await wait(5000);
    expect(scrollToMock).not.toHaveBeenCalled();
    await plain.unmount();
  });

  it('leaving the screen before the nudge cancels it', async () => {
    const { scrollTo, view } = await mount();
    await view.unmount();
    await wait(5000);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('SnapCarousel sweep hint (one smooth move out and back)', () => {
  const END = 3 * STEP;                                            // the last of the four items
  const xs = (scrollTo: jest.Mock) => targets(scrollTo);

  it('moves once, smoothly, from the first item to the last and straight back to exactly the start, then never again', async () => {
    const { scrollTo } = await mount({ hintStyle: 'sweep', hintDelay: 200, hintDuration: 1000 });
    await wait(150);
    expect(scrollTo).not.toHaveBeenCalled();                       // waits a moment first
    await wait(1400);                                              // 1550 ms: the whole 1000 ms movement (starting at 200) is over
    const path = xs(scrollTo);
    expect(path.length).toBeGreaterThan(10);                       // many small moves, not one jump
    expect(path[path.length - 1]).toBe(0);                         // back exactly where it began
    const peak = Math.max(...path);
    expect(peak).toBe(END);                                        // it really reached the last item
    const top = path.indexOf(peak);
    for (let i = 1; i <= top; i++) expect(path[i]).toBeGreaterThanOrEqual(path[i - 1]);                 // one way out ...
    for (let i = top + 1; i < path.length; i++) expect(path[i]).toBeLessThanOrEqual(path[i - 1]);       // ... one way back, no stop between
    expect(scrollTo.mock.calls.every((c) => (c[0] as { animated: boolean }).animated === false)).toBe(true);
    const count = path.length;
    await wait(60000);
    expect(xs(scrollTo)).toHaveLength(count);                      // no loop
  });

  it('stops the moment the person touches the list', async () => {
    const { scrollTo } = await mount({ hintStyle: 'sweep', hintDelay: 100, hintDuration: 1000 });
    await wait(400);
    const before = xs(scrollTo).length;
    expect(before).toBeGreaterThan(0);
    await fireEvent(scrollerHost('car').parent as never, 'touchStart');
    await wait(3000);
    expect(xs(scrollTo)).toHaveLength(before);                     // nothing more: no slide back against their finger
  });

  it('is skipped when the system asks for reduced motion', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const reduced = await mount({ hintStyle: 'sweep', hintDelay: 100, hintDuration: 500 });
    await wait(2000);
    expect(reduced.scrollTo).not.toHaveBeenCalled();
  });

  it('waits while hintEnabled is false, then starts its own delay once it turns true (a dialog was on screen), and plays once', async () => {
    const view = await renderThemed(<Carousel hintStyle="sweep" hintDelay={200} hintDuration={500} hintEnabled={false} />);
    await fireEvent(layoutView('car'), 'layout', layout);
    await wait(5000);
    expect(scrollToMock).not.toHaveBeenCalled();                   // the dialog is still open: nothing moves
    await view.rerender(<Carousel hintStyle="sweep" hintDelay={200} hintDuration={500} hintEnabled />);
    await wait(150);
    expect(scrollToMock).not.toHaveBeenCalled();                   // its own short wait first
    await wait(1000);
    const path = targets(scrollToMock);
    expect(path.length).toBeGreaterThan(5);
    expect(path[path.length - 1]).toBe(0);
    const count = path.length;
    await wait(60000);
    expect(targets(scrollToMock)).toHaveLength(count);
  });
});
