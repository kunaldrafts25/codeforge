'use client'

import { useEffect, useState } from 'react'
import { api } from './api'
import { parseJudgeCapability, parseReviewedTests, type PublicResource } from './study'

function useStudyResource<T>(path: string, parse: (data: unknown) => T) {
  const [resource, setResource] = useState<PublicResource<T>>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setResource({ state: 'loading' })
    void api
      .get<unknown>(path, { signal: controller.signal, timeout: 8000 })
      .then(response => {
        if (controller.signal.aborted) return
        setResource({ state: 'ready', data: parse(response.data) })
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setResource({ state: 'error' })
      })
    return () => controller.abort()
  }, [path, parse, attempt])

  return {
    resource,
    retry: () => setAttempt(attempt => attempt + 1),
  }
}

export function useReviewedTests() {
  return useStudyResource('/quiz/tests', parseReviewedTests)
}

export function useJudgeCapability() {
  return useStudyResource('/practice/capabilities', parseJudgeCapability)
}
