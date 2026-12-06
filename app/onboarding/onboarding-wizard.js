'use client';

import { useState } from 'react';
import { NEWS_TOPICS } from '../../lib/news-topics.js';
import { HOME_MODULES, DEFAULT_HOME_MODULES } from '../../lib/home-modules.js';
import { OPTIONAL_FEATURES, DEFAULT_OPTIONAL_FEATURES } from '../../lib/optional-features.js';
import { saveNewsInterests } from './actions.js';

const HEADINGS = [
  ['Welcome to Oge', 'A simpler space for everything you learn and create.'],
  ['Your news, your interests', 'Pick up to 10 topics or skip for a general news feed.'],
  ['Make your workspace yours', 'Choose the tools you want on your homepage. You can change this later in Settings.'],
];

export default function OnboardingWizard({ initialInterests = [] }) {
  const [step, setStep] = useState(0);
  const [interests, setInterests] = useState(initialInterests.length ? initialInterests : ['Technology', 'Artificial Intelligence', 'Science']);
  const [modules, setModules] = useState([...DEFAULT_HOME_MODULES]);
  const [optionalFeatures, setOptionalFeatures] = useState([...DEFAULT_OPTIONAL_FEATURES]);
  const [submitting, setSubmitting] = useState(false);

  function advance() {
    setStep((current) => Math.min(current + 1, 2));
  }

  function toggleInterest(topic) {
    setInterests((current) => current.includes(topic)
      ? current.filter((item) => item !== topic)
      : current.length >= 10 ? current : [...current, topic]);
  }

  function toggleModule(id) {
    setModules((current) => current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]);
  }

  return (
    <section className="oge-onboarding-wizard" aria-labelledby="wizard-title">
      <header className="oge-wizard-header">
        <span className="oge-eyebrow">PERSONALIZE YOUR WORKSPACE</span>
        <span className="oge-wizard-step">STEP {step + 1} / 3</span>
      </header>
      <div className="oge-wizard-progress" aria-label={`Step ${step + 1} of 3`}>
        {[0, 1, 2].map((index) => <span key={index} className={index <= step ? 'is-active' : ''} />)}
      </div>
      <div className="oge-wizard-intro">
        <h1 id="wizard-title">{HEADINGS[step][0]}<span>.</span></h1>
        <p>{HEADINGS[step][1]}</p>
      </div>

      <form action={saveNewsInterests} onSubmit={(event) => {
        if (step !== 2) {
          event.preventDefault();
          advance();
          return;
        }
        setSubmitting(true);
      }}>
        {/* Keep all choices in the single existing server action, even when
            the corresponding wizard step is not currently displayed. */}
        {interests.map((topic) => <input key={topic} type="hidden" name="interest" value={topic} />)}
        {modules.map((id) => <input key={id} type="hidden" name="homeModule" value={id} />)}
        {optionalFeatures.map((id) => <input key={id} type="hidden" name="optionalFeature" value={id} />)}
        {step === 2 && <input type="hidden" name="wizardComplete" value="true" />}
        {step === 0 && <div className="oge-wizard-welcome">
          <span className="oge-wizard-monogram" aria-hidden="true">O</span>
          <h2>One home for your ideas.</h2>
          <p>Keep Notes, useful links and study tools together. We&apos;ll only ask for a few preferences to get you started.</p>
          <p className="oge-onboarding-description">This setup takes just a few choices. You can personalize your homepage again at any time.</p>
        </div>}
        {step === 1 && <>
          <div className="oge-wizard-choice-grid">
            {NEWS_TOPICS.map((topic) =>
              <button key={topic} type="button"
                className={`oge-wizard-choice ${interests.includes(topic) ? 'is-selected' : ''}`}
                aria-pressed={interests.includes(topic)}
                onClick={() => toggleInterest(topic)}>
                <span aria-hidden="true">{interests.includes(topic) ? '✓' : '+'}</span>{topic}
              </button>)}
          </div>
          <p className="oge-onboarding-description">{interests.length}/10 selected · All choices optional.</p>
        </>}
        {step === 2 && <>
          <div className="oge-wizard-choice-grid oge-wizard-modules">
            {HOME_MODULES.map((item) => <button key={item.id} type="button"
              className={`oge-wizard-choice oge-wizard-module ${modules.includes(item.id) ? 'is-selected' : ''}`}
              aria-pressed={modules.includes(item.id)}
              onClick={() => toggleModule(item.id)}>
              <span aria-hidden="true">{modules.includes(item.id) ? '✓' : '+'}</span>
              <span><strong>{item.label}</strong><small>{item.description}</small></span>
            </button>)}
          </div>
          <div className="oge-wizard-optional-features">
            <h2>Optional tools</h2>
            <p className="oge-onboarding-description">Switch off News or Dictionary if you prefer a simpler workspace. You can change this in Settings.</p>
            <div className="oge-wizard-choice-grid oge-wizard-modules">
              {OPTIONAL_FEATURES.map((item) => <button key={item.id} type="button"
                className={`oge-wizard-choice oge-wizard-module ${optionalFeatures.includes(item.id) ? 'is-selected' : ''}`}
                aria-pressed={optionalFeatures.includes(item.id)}
                onClick={() => setOptionalFeatures((current) => current.includes(item.id)
                  ? current.filter((id) => id !== item.id) : [...current, item.id])}>
                <span aria-hidden="true">{optionalFeatures.includes(item.id) ? '✓' : '+'}</span>
                <span><strong>{item.label}</strong><small>{item.description}</small></span>
              </button>)}
            </div>
          </div>
          <div className="oge-wizard-module-tools">
            <span>{modules.length} chosen · Hidden tools still work when available.</span>
            <button type="button" onClick={() => { setModules([...DEFAULT_HOME_MODULES]); setOptionalFeatures([...DEFAULT_OPTIONAL_FEATURES]); }}>Use recommended</button>
            <button type="button" onClick={() => { setModules([]); setOptionalFeatures([]); }}>Choose later</button>
          </div>
        </>}
        <div className="oge-wizard-actions">
          {step > 0
            ? <button type="button" className="oge-skip-button" disabled={submitting} onClick={() => setStep(step - 1)}>← Back</button>
            : <span className="oge-onboarding-description">OGE · YOUR SPACE</span>}
          <div className="oge-wizard-actions-right">
            {step === 1 && <button type="button" className="oge-skip-button" onClick={() => { setInterests([]); advance(); }}>Skip news</button>}
            {step < 2
              ? <button key="continue" type="button" className="oge-google-button" onClick={(event) => {
                  event.preventDefault();
                  advance();
                }}>Continue →</button>
              : <button key="finish" type="submit" className="oge-google-button" disabled={submitting}>{submitting ? 'Saving…' : 'Finish setup →'}</button>}
          </div>
        </div>
      </form>
    </section>
  );
}
