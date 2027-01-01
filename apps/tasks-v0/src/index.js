export { createTasksAgent } from './Agent.js';
export { buildStandardRolePolicy, STANDARD_ROLE_TABLE } from './rolePolicy.js';
export { computeStatus, detectCycle } from './dag.js';
export { taskHasWords } from './taskWords.js';
export { buildSkills } from './skills/index.js';
// the task verbs themselves, for a host that holds the circle's store (a household bot): its chores ARE these
export { TASK_CORES, EDIT_TASK_CORE, EDITABLE_TASK_FIELDS } from './skills/index.js';

// tasks-v0 as a `@onderling/manifest-host`
// mountable + the in-process multi-circle runtime that the demo +
// proof both consume.
export { createTasksMountable }   from './mountable.js';
export { buildMultiCircleRuntime }  from './buildMultiCircleRuntime.js';
export { tasksManifest }          from '../manifest.js';
