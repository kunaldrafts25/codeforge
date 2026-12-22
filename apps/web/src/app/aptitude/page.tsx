'use client'

import Link from 'next/link'
import { ArrowRight, BookOpen, Clock3 } from 'lucide-react'
import { useReviewedTests } from '@/lib/useStudyResource'

export default function AptitudePage() {
  const { resource, retry } = useReviewedTests()
  return (
    <div className="cf-home">
      <div className="cf-wrap cf-catalog">
      <div className="cf-catalog-heading">
        <span className="cf-eyebrow"><BookOpen size={16} aria-hidden="true" /> Assessment catalog</span>
        <h1>Sharpen your aptitude.</h1>
        <p>Timed, reviewed objective assessments. Your server timer starts when you begin.</p>
      </div>
      {resource.state === 'loading' ? (
        <div className="cf-catalog-state" role="status">
          <h2>Loading reviewed tests…</h2>
          <p>Checking the published assessment catalog.</p>
        </div>
      ) : resource.state === 'error' ? (
        <div className="cf-catalog-state">
          <h2>Could not load the catalog</h2>
          <p role="alert">Check your connection and try again. No assessment availability has been inferred.</p>
          <button className="cf-button cf-button-primary" type="button" onClick={retry}>Retry catalog</button>
        </div>
      ) : resource.data.length === 0 ? (
        <div className="cf-catalog-state" role="status">
          <h2>No reviewed tests are available yet.</h2>
          <p>Assessments appear after a staff reviewer approves them. Check back or explore coding practice.</p>
          <Link className="cf-button cf-button-primary" href="/problems">Explore coding problems <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
      ) : (
        <>
          <p className="cf-catalog-count" role="status">{resource.data.length} {resource.data.length === 1 ? 'reviewed assessment' : 'reviewed assessments'}</p>
          <div className="cf-catalog-list">
            {resource.data.map(test => (
              <Link key={test.slug} href={`/aptitude/${test.slug}`} className="cf-catalog-card">
                <span className="cf-route-icon"><BookOpen size={24} aria-hidden="true" /></span>
                <div>
                  <h2>{test.title}</h2>
                  {test.description ? <p>{test.description}</p> : null}
                  <span className="cf-catalog-meta"><Clock3 size={14} aria-hidden="true" /> {test.durationMinutes} min · {test.questionCount} questions</span>
                </div>
                <ArrowRight size={20} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </>
      )}
      </div>
    </div>
  )
}
