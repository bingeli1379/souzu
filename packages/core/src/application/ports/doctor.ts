// What a plugin's own check found (config-and-rules.md, doctor). An error refuses the start;
// a warning is printed and the engine starts anyway.
export interface DoctorFinding {
  level: 'error' | 'warning'
  message: string
  // A command that puts it right, for the person to copy and run themselves, e.g. how to
  // install a missing CLI (D108).
  fix?: string
  // Pushing the statuses to the tracker (TrackerPort.pushStatuses) puts it right, so the
  // Workflow page offers the push on it (D159).
  pushFixes?: boolean
}
