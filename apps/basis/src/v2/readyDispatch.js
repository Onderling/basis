/**
 * THE CIRCLE BOT'S DISPATCH OF A READY COMMAND, once for the web and the phone shell.
 *
 * A command the bot has resolved (`{opId, args, appOrigin}`: a model's pick, a slash line, a row button) goes through
 * the router: a missing field becomes a follow-up (one question in the chat, or a form), an op that declares a confirm
 * waits for the yes (`runConfirmGate`), an op the circle cannot run is said, and a ready one is executed by the shell.
 * The shells only paint: they hand in how to say a thing, how to draw a form, and the execute tail.
 *
 * THE DOOR TRAVELS WITH THE COMMAND. The door a command came through (`doorOnly(turn)`: a model's pick brings the door
 * `model` and the ops its line was offered) is held by whatever waits for the person: the follow-up and the form carry
 * it (`turn`), the confirm's yes runs with it, and the execute tail is handed it. A form answered later runs through
 * the same door as the line that opened it, so the waist judges the model's pick whichever way it comes back
 * (modelPickFence.js). A shell does not pass the door on by hand at each step.
 */
import { resolveDispatch } from '../router.js';
import { runConfirmGate } from './confirmGate.js';
import { doorOnly } from '../ownActions.js';
import { beginFollowUp, beginFormFollowUp, completeFollowUp, completeMultiFieldFollowUp } from '@onderling/kring-host/followUp';

/**
 * @param {object} a
 * @param {object|(() => object)} a.catalogue
 * @param {(key: string, vars?: object) => string} a.t
 * @param {(ready: object, door: object|undefined) => any} a.execute        the shell's execute tail (capability gate, the
 *        call with `door` as its context, the reply's paint)
 * @param {(opId: string) => any} a.refuse                                  say that this op cannot run here
 * @param {(pending: object) => any} a.askOne                               one missing field: hold `pending`, say its question
 * @param {(form: object) => any} a.askForm                                 2+ missing fields: hold `form`, draw it
 * @param {() => any} a.needsInfo                                           a form with no field names
 * @param {(request: object) => any} a.presentConfirm                       resolves truthy only on the person's yes
 * @param {() => any} a.confirmCancelled                                    the quiet notice of a no
 * @returns {{dispatchReady: (cmd: object, turn?: object|string) => Promise<any>,
 *            answerFollowUp: (pending: object, text: string) => Promise<any>,
 *            submitForm: (form: object, values: object) => Promise<any>}}
 */
export function createReadyDispatch({ catalogue, t, execute, refuse, askOne, askForm, needsInfo, presentConfirm, confirmCancelled }) {
  for (const [name, fn] of Object.entries({ execute, refuse, askOne, askForm, needsInfo, presentConfirm })) {
    if (typeof fn !== 'function') throw new TypeError(`createReadyDispatch: ${name} is required`);
  }
  const catalogueOf = typeof catalogue === 'function' ? catalogue : () => catalogue;

  /** `turn`: the turn's (or a tap's) context; only its door goes on (`doorOnly`). */
  async function dispatchReady({ opId, args, appOrigin } = {}, turn) {
    const door = doorOnly(turn);
    const cat = catalogueOf();
    let route;
    try { route = resolveDispatch({ kind: 'slash', opId, args: args || {}, appOrigin, command: '(bot)', body: '' }, cat); }
    catch { return refuse(opId); }
    if (route.kind === 'needsForm') {
      const one = beginFollowUp({ dispatch: route, t });
      if (one) return askOne(withTurn(one, door));
      const form = beginFormFollowUp({ dispatch: route, t });
      if (form) return askForm(withTurn(form, door));
      return needsInfo();
    }
    if (route.kind === 'needsConfirm') {
      // `undefined` when the person said no (or the presenter broke): the op never ran
      let reply;
      await runConfirmGate({
        route, catalogue: cat, t, present: presentConfirm, onCancelNotice: () => confirmCancelled?.(),
        execute: async (ready) => { reply = await execute(ready, door); },
      });
      return reply;
    }
    if (route.kind !== 'ready') return refuse(opId);
    return execute(route, door);
  }

  return {
    dispatchReady,
    /** The person's answer to a one-field follow-up: run through the door that asked it. */
    answerFollowUp: (pending, text) => {
      const ready = completeFollowUp({ pending, text });
      return dispatchReady({ opId: ready.opId, args: ready.args, appOrigin: ready.appOrigin }, pending?.turn);
    },
    /** A filled form: run through the door that opened it. */
    submitForm: (form, values) => {
      const ready = completeMultiFieldFollowUp({ pending: form, values });
      return dispatchReady({ opId: ready.opId, args: ready.args, appOrigin: ready.appOrigin }, form?.turn);
    },
  };
}

/** A follow-up with the door it was opened by (`turn`, read back by `answerFollowUp`, `submitForm`, `followUpClaim`). */
function withTurn(pending, door) {
  return door ? { ...pending, turn: door } : pending;
}
