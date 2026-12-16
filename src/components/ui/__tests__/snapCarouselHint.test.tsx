import React from 'react';
import { AccessibilityInfo, ScrollView, Text as RNText } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { SnapCarousel, resetSnapCarouselHints } from '@/components/ui/motion/SnapCarousel';
import { renderThemed } from '../testing/testUtils';

/**
 * The metric cards used to advance on a timer, round and round. They now give one hint that there is more on the right: slide one item to
 * the left, hold, slide back, and stay still. These tests pin that behaviour: exactly one nudge and one return, never again, and never against the user.
 */
const DATA = ['a', 'b', 'c', 'd'];
const STEP = 100 + 14;

function Carousel({ hintKey = 'test-rings', ...rest }: { hintKey?: string; hintDelay?: number; hintHold?: number }) {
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
  it('slides one item to the left, then back to the start, once, and never again', async () => {
    const { scrollTo } = await mount();
    await wait(800);
    expect(scrollTo).not.toHaveBeenCalled();                       // it waits a moment first
    await wait(200);                                               // 900 ms: slide to the next item
    expect(targets(scrollTo)).toEqual([STEP]);
    await wait(1100);                                              // 2000 ms: back to the start
    expect(targets(scrollTo)).toEqual([STEP, 0]);
    await wait(60000);                                             // a minute later: nothing more, no loop
    expect(targets(scrollTo)).toEqual([STEP, 0]);
    expect(scrollTo.mock.calls.every((c) => (c[0] as { animated: boolean }).animated)).toBe(true);
  });

  it('does not repeat when the same screen is opened again in the same app session, and does for another key', async () => {
    const first = await mount();
    await wait(2100);
    expect(targets(first.scrollTo)).toEqual([STEP, 0]);
    await first.view.unmount();
    scrollToMock.mockClear();
    const again = await mount();
    await wait(5000);
    expect(again.scrollTo).not.toHaveBeenCalled();
    await again.view.unmount();
    scrollToMock.mockClear();
    const other = await mount({ hintKey: 'another-list' });
    await wait(2100);
    expect(targets(other.scrollTo)).toEqual([STEP, 0]);
  });

  it('stops the moment the person touches the list: it does not slide back against their finger', async () => {
    const { scrollTo } = await mount();
    await wait(950);
    expect(targets(scrollTo)).toEqual([STEP]);
    await fireEvent(screen.getByTestId('car'), 'touchStart');
    await wait(5000);
    expect(targets(scrollTo)).toEqual([STEP]);                      // no "back": the person is in charge now
  });

  it('a touch before the nudge cancels it altogether', async () => {
    const { scrollTo } = await mount();
    await fireEvent(screen.getByTestId('car'), 'touchStart');
    await wait(5000);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('starting to drag the list cancels the slide back', async () => {
    const { scrollTo } = await mount();
    await wait(950);
    await fireEvent(scrollerHost('car'), 'scrollBeginDrag');
    await wait(5000);
    expect(targets(scrollTo)).toEqual([STEP]);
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
