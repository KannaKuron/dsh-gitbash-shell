/** Remote environment adapter. Preserve the registry's own identity, errors and approval field. */
import { escalationHint, remoteRunners } from './remote-bash.js'

export function withEscalationHint(error, escalationModes, llmModule) {
  return escalationHint(error, escalationModes, llmModule, 'in this environment')
}

export function createEnvironmentBashRunners(options) {
  return remoteRunners(options, {
    service: 'environments', label: 'environment', location: 'in environment',
    platform: 'in POSIX environments', escalation: 'escalationEnvironment',
    unavailable: 'EnvironmentUnavailableError', unavailableCode: 'ENVIRONMENT_UNAVAILABLE',
    stopped: 'ENVIRONMENT_RUN_STOPPED', unknown: 'ENVIRONMENT_OUTCOME_UNKNOWN',
    withEscalationHint,
  })
}
