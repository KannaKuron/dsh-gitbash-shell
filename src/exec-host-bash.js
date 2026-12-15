/** Remote host adapter. Preserve the registry's own identity, errors and approval field. */
import { escalationHint, remoteRunners } from './remote-bash.js'

export function withEscalationHint(error, escalationModes, llmModule) {
  return escalationHint(error, escalationModes, llmModule, 'on this host')
}

export function createExecHostBashRunners(options) {
  return remoteRunners(options, {
    service: 'execHosts', label: 'host', location: 'on host',
    platform: 'on POSIX hosts', escalation: 'escalationHost',
    unavailable: 'HostUnavailableError', unavailableCode: 'HOST_UNAVAILABLE',
    stopped: 'EXEC_HOST_RUN_STOPPED', unknown: 'EXEC_HOST_OUTCOME_UNKNOWN',
    withEscalationHint,
  })
}
