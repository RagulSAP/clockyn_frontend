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

function Carousel({ hintKey = 'test-rings', ...rest }: { hintKey?: string; hintDelay?: number; hintStep?: number; hintHold?: number }) {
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
