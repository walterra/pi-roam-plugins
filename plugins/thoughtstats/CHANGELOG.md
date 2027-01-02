## [Unreleased]

### Changed

- Add the Pi trademark notice to the README and package NOTICE, and use the Pi word mark consistently in the documentation.

## [0.1.3]

### Fixed

- The live rate no longer keeps falling while a tool call runs and the model is not thinking. It now uses the transcript's reveal state to count only active thinking time, hides the rate while idle, and excludes the tool-call gap when thinking resumes. A growth-and-timeout fallback covers browsers without the reveal marker.

## [0.1.2]

### Fixed

- The Show/Hide button sits at its intended distance again: with the stylesheet reaching the page, the extra left padding made it too far from the figures, so it is removed and the row's gap sets the spacing.
- The stylesheet never reached the page: its CSP (`style-src 'self'`) refuses an inline `<style>` element, so the chips, the figures and the Show/Hide button fell back to unstyled defaults. The rules now go in through an adopted CSSOM stylesheet, which the CSP allows, and the intended spacing of the Show/Hide button applies.

## [0.1.1]

### Fixed

- The live rate no longer jumps to an unreasonable figure when a thinking row is remounted (for example after navigating away from a thinking conversation and back): the rate now measures only the tokens added since the row was first observed, not the whole thought divided by the seconds since.

### Changed

- A little more padding to the left of the Show/Hide button.

## [0.1.0]

### Added

- Initial release: thinking text hidden in the transcript's thought rows and the live thought, with ≈ token figures and the live rate in their place.
