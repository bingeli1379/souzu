import type { TrackerPort } from '../application/ports/tracker'

// Test double: only the methods a test passes exist; calling any other one fails the test.
export function trackerStub(methods: Partial<TrackerPort>): TrackerPort {
  return new Proxy(methods as TrackerPort, {
    get: (target, key: string) =>
      key in target
        ? target[key as keyof TrackerPort]
        : // A field, or a method callers look for before calling: left out means unset.
          key === 'assignee' ||
            key === 'inScope' ||
            key === 'setEpic' ||
            key === 'itemsUnder' ||
            key === 'lastStatusChange' ||
            key === 'createEpic' ||
            key === 'sprints' ||
            key === 'moveToSprint' ||
            key === 'closedSprints' ||
            key === 'sprintItems' ||
            key === 'archive' ||
            key === 'restore' ||
            key === 'archived' ||
            key === 'nextSprintName' ||
            key === 'planEpic' ||
            key === 'components' ||
            key === 'roadmapDoctor' ||
            key === 'enableBacklog'
          ? undefined
          : () => Promise.reject(new Error(`tracker.${key} was not expected`)),
  })
}
