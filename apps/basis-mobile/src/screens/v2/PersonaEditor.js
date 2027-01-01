import PartWindow from './PartWindow.js';
import React, { useEffect, useState, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCircleMediaComposition } from '../../core/circleMedia.js';
import { circleCarriesMedia } from '../../../../basis/src/v2/profileMediaReseal.js';
import { t } from '../../core/localisation.js';
import { makeCirclePolicyStoreRN } from '../../core/circleStoresRN.js';
import CircleMijScreen from './CircleMijScreen.js';   // mij#personas — the "Mij → persona's" surface (replaces the single-persona About-me content, web parity with openAboutMePanel)

/**
 * The "Mij → persona's" surface as a panel, so BOTH places that can reach it render the same one:
 * a circle's agents surface (a profile row) and the Me tab, whose profile page points at it twice —
 * "offerings now live under Me → personas" and the location-disclosure hint. It used to be written
 * inline inside `CircleDetail`, so the Me tab had nothing to open and its pointer degraded to plain
 * text: the signpost was real, the door was not.
 *
 * The circle-scoped extras are optional on purpose. Opened from Me there is no ONE circle — the
 * panel takes the whole circle LIST and shows the per-circle table, which is what it does on web
 * too, where it has always been a global overlay.
 */
function PersonaEditor({
  personaId, onClose, callSkill, circles = [],
  emitMemberProps = null, lastShared = null, resealMediaForCircle = null, profilePicture = null,
}) {
  // Which circles can carry a picture right now (a seal strategy for their media) — Mij does not offer the picture
  // where a share would have to drop it, and says why (web parity: circleApp's `carriesMedia`).
  const [carriesMedia, setCarriesMedia] = useState(() => new Map());
  useEffect(() => {
    if (!personaId) return undefined;
    let alive = true;
    (async () => {
      const store = makeCirclePolicyStoreRN(AsyncStorage);
      const m = new Map();
      for (const c of circles) {
        const cid = c?.id ?? c?.circleId;
        if (!cid) continue;
        const pol = await store.get(cid).catch(() => null);
        m.set(cid, circleCarriesMedia(pol, await getCircleMediaComposition(cid, pol).catch(() => null)));
      }
      if (alive) setCarriesMedia(m);
    })();
    return () => { alive = false; };
  }, [personaId, circles]);
  const canCarryMedia = useCallback((cid) => (carriesMedia.has(cid) ? carriesMedia.get(cid) : null), [carriesMedia]);
  return (
    // the shared window (PartWindow): title, ✕, a touch outside, the back key and a swipe down close it; it scrolls,
    // and has no Save at its foot (only the name has its own Save beside it)
    <PartWindow visible={!!personaId} title={t('circle.mij.title')} onClose={onClose} testID="circle-aboutme-panel">
      {personaId ? (
        <CircleMijScreen
          callSkill={callSkill} emitMemberProps={emitMemberProps} lastShared={lastShared}
          resealMediaForCircle={resealMediaForCircle} profilePicture={profilePicture}
          personaId={personaId} circles={circles} canCarryMedia={canCarryMedia}
        />
      ) : null}
    </PartWindow>
  );
}

export default PersonaEditor;
