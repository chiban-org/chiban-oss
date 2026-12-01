import { capitalisedWithArticle, withArticle } from '@/features/packs/labelForms'
import { recordsRequest, recordsRequestForms, recordsRequests } from '@/features/packs/vocabulary'

export function requestsTitle(): string {
  return recordsRequests()
}

export function requestsNoPermissionAction(): string {
  return `see ${requestsTitle()}`
}

export function receivedThanks(): string {
  return `Thank you. The town has your ${recordsRequest()}.`
}

export function logRequestTitle(): string {
  return `Log ${withArticle(recordsRequestForms())}`
}

export function redactPurposeOptions(): [string, string][] {
  return [
    ['public', 'The public website'],
    ['rtk_release', capitalisedWithArticle(recordsRequestForms())],
  ]
}

export function releaseHintWithoutRequest(): string {
  return `A copy for ${withArticle(recordsRequestForms())} is approved in the release step on the request page.`
}

export function releaseHintForRequest(): string {
  return `A copy for this ${recordsRequest()} is approved in the release step on the`
}
