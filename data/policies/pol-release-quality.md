---
id: pol-release-quality
title: Release Quality Gate Policy
owner: eng-qa
updated: 2024-08-30
---

# Release Quality Gate Policy

This policy sets the checks every build must pass before it reaches customers, and how fast those checks must be done so that releases are not held up.

## 1. Sign-off window

Every release needs Quality Assurance sign-off within 3 working days of the build being delivered. If Quality Assurance cannot meet the window, the head of Engineering decides whether to extend it by up to 2 working days.

## 2. Blocking defects

A release with any open critical defect is blocked. A critical defect is one that stops a dispatcher from planning or a driver from completing a route, and it must be fixed or formally waived by the head of Product & Design.

## 3. Regression coverage

The regression suite must cover at least 90 percent of customer-facing screens, and a release must pass at least 95 percent of its tests on the first full run. Core Platform and Mobile Apps own fixing failing tests in their own code within 2 working days.

## 4. Hotfixes

Hotfixes may skip full regression only with sign-off from the Quality Assurance lead and the Core Platform lead. A skipped regression run must be completed within 5 working days after the hotfix ships.

## 5. Release notes

Quality Assurance gives Customer Support release notes and known issues at least 1 working day before release. Support confirms in writing that its agents have read them.

## 6. Release cadence

Core Platform ships a scheduled release every 2 weeks and Mobile Apps every 3 weeks. Missing two consecutive releases is reported to the Executive Office by Product Management.
