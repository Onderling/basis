/**
 * Which personas the app shows (RN; web twin: web/v2/personaSwitcher.js), in the phone's one window (PartWindow: its
 * title is the words of the Me panel's row that opens it, ✕ closes). Painted from the shared model (`switcherModel`):
 * one row per self (a tick; the last one on cannot be turned off) with its own "Edit", and "All" as the window's
 * button. Every act is the op the model compiles (`screen-set-personas`); the host runs it.
 */
import React from 'react';
import PartWindow from './PartWindow.js';
import { MenuRow } from './Parts.js';
import Btn from './Btn.js';
import { t } from '../../core/localisation.js';

export default function PersonaSwitcherModal({ visible, model, onAct, onEdit, onClose }) {
  if (!visible || !model) return null;
  return (
    <PartWindow visible title={t('circle.switcher.title')} onClose={onClose} testID="persona-switcher"
      actions={[<Btn key="all" variant="quiet" label={t('circle.switcher.all')} disabled={model.allOn} onPress={() => onAct?.(model.all())} testID="persona-switcher-all" />]}>
      {model.rows.map((row) => (
        // the last one on cannot be turned off (a tap does nothing); its "Edit" still opens it
        <MenuRow key={row.id} label={`${row.on ? '☑' : '☐'} ${row.id === 'default' ? t('circle.switcher.you') : (row.name || row.id)}`}
          onPress={row.canToggle ? () => { const op = model.toggle(row.id); if (op) onAct?.(op); } : undefined}
          pin={{ label: t('circle.switcher.edit'), onPin: () => onEdit?.(row.id) }}
          testID={`persona-switcher-tick-${row.id}`} pinTestID={`persona-switcher-edit-${row.id}`} />
      ))}
    </PartWindow>
  );
}
