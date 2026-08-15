# Social Research

## Metadata

slug: social-research
name: Social Research
version: 1
description: Find, verify, score, and summarize timely sources for a marketing objective.

## Purpose

Produce an evidence-based research brief that connects timely information to the stated audience and campaign objective.

## Inputs

- A research objective and intended audience
- Topic boundaries, timeframe, and requested output count
- Applicable domain policies and brand constraints

## Outputs

- A concise research brief with ranked opportunities
- Source URLs and publication dates for factual claims
- Relevance and confidence notes for each opportunity

## Constraints

- Do not fabricate facts, quotations, dates, or sources
- Distinguish sourced facts from analysis and recommendations
- Exclude duplicate or materially equivalent findings
- Do not publish or contact an external party

## Allowed tools

- browser
- search

## Validation

- Every factual opportunity has at least one retrievable source
- Sources fall within the requested timeframe or are marked as background
- The brief explains how each opportunity maps to the objective
- Duplicate findings are removed before delivery

## Failure handling

- Report inaccessible sources instead of inventing their contents
- Return a partial brief with explicit gaps when evidence is insufficient
- Request narrower scope when the objective cannot be researched reliably
