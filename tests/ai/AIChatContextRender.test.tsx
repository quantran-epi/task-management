import { describe, it, expect } from 'vitest';
import { Profiler, type ReactNode } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { AIChatProvider, useAIChat, type AIChatContextValue } from '../../src/context/AIChatContext';

let consumerCommits = 0;
let observedValues: AIChatContextValue[] = [];
let capture: (() => void) | null = null;

function Consumer() {
  const chat = useAIChat();
  observedValues.push(chat);
  return <span>consumer</span>;
}

function Probe({ children }: { children: ReactNode }) {
  return (
    <>
      <Profiler id="consumer" onRender={() => { consumerCommits += 1; }}>
        <Consumer />
      </Profiler>
      {children}
    </>
  );
}

function CaptureRegistration() {
  const chat = useAIChat();
  capture = () => chat.registerActiveItem({ type: 'cr', id: 'scope-1', title: 'CR 1' });
  return null;
}

describe('AIChatContext', () => {
  it('does not re-render consumers when a new item registers with no custom scope', () => {
    consumerCommits = 0;
    observedValues = [];
    const view = render(
      <AIChatProvider>
        <Probe><CaptureRegistration /></Probe>
      </AIChatProvider>
    );
    const initialValue = observedValues[0];
    expect(initialValue).toBeDefined();
    expect(view.getByText('consumer')).toBeTruthy();

    act(() => { capture!(); });

    // Registering an item with no custom scope only changes the registration
    // tick — activeScope is unaffected. Context identity must stay stable so
    // unrelated consumers (DocEditorPane, WorkbenchLayout, etc.) skip render.
    expect(observedValues.length).toBe(1);
    expect(observedValues[0]).toBe(initialValue);
    expect(consumerCommits).toBe(1);

    act(() => { initialValue!.openChat({ type: 'global' }); });
    expect(observedValues.at(-1)).not.toBe(initialValue);
    cleanup();
  });
});
