/**
 * basis-mobile v2 — the Me panel (RN; web: personaPanel.js): what the persona button opens, over the tab that is
 * showing, in the phone's one window (PartWindow: the name as its title, ✕, closed by the ✕, a touch outside, the back
 * key and a swipe down). What it lists is the shared projection (`mePanelView`, src/v2/personaPanel.js): a tab per
 * persona when there are several (the shared tabs part), the rows (the availability with "Change", the others ending
 * in "›") and the first Me action as the window's primary button ("Share my card"). Paint only: the host says what
 * each tap does.
 */
import React from 'react';
import PartWindow from './PartWindow.js';
import { CircleTabs, MenuRow, OpenRow } from './Parts.js';
import Btn from './Btn.js';

export default function PersonaPanelSheet({ visible, view, onRow, onTab, onAction, onClose }) {
  if (!view) return null;
  const actions = [
    ...(view.more ?? []).map((a) => <Btn key={a.id} variant="quiet" label={a.label} onPress={() => onAction?.(a.id)} testID={`profile-${a.id}`} />),
    ...(view.primary ? [<Btn key={view.primary.id} variant="primary" label={view.primary.label} onPress={() => onAction?.(view.primary.id)} testID={`profile-${view.primary.id}`} />] : []),
  ];
  return (
    <PartWindow visible={!!visible} title={view.title} onClose={onClose} actions={actions.length ? actions : null} testID="persona-panel">
      {view.tabs.length > 0 ? (
        <CircleTabs tabs={view.tabs} active={view.activeTab} onTab={(id) => onTab?.(id)} testID="persona-panel-tabs"
          tabTestID={(id) => `persona-panel-tab-${id}`} />
      ) : null}
      {view.rows.map((r) => (r.change
        // the availability row is changed in place: its words, then "Change" (the menu row with its own text button)
        ? <MenuRow key={r.id} label={r.label} sub={r.sub} onPress={() => onRow?.(r.id)} pin={{ label: r.change, onPin: () => onRow?.(r.id) }}
          testID={`persona-panel-${r.id}`} pinTestID={`persona-panel-${r.id}-change`} />
        : <OpenRow key={r.id} label={r.label} sub={r.sub} onOpen={() => onRow?.(r.id)} testID={`persona-panel-${r.id}`} />))}
    </PartWindow>
  );
}
