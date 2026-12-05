export const resumePrintStyles = `
.resume-sheet,.resume-sheet * { box-sizing:border-box; }
.resume-sheet { color:#202837; font:var(--resume-size)/1.43 var(--resume-font); overflow-wrap:anywhere; print-color-adjust:exact; }
.resume-sheet h1,.resume-sheet h2,.resume-sheet h3,.resume-sheet p { margin:0; line-height:inherit; }
.resume-sheet .resume-doc-header { margin-bottom:var(--resume-gap); padding-bottom:11px; border-bottom:2px solid var(--resume-accent); break-inside:avoid; }
.resume-sheet h1 { color:var(--resume-accent); font-size:2.65em; line-height:1.07; font-weight:700; }
.resume-sheet .resume-headline { font-size:1.13em; font-weight:600; margin-top:5px; }
.resume-sheet .resume-contact { font-size:.91em; color:#425069; margin-top:7px; }
.resume-sheet .resume-doc-body section { margin:var(--resume-gap) 0 0; min-width:0; }
.resume-sheet .resume-doc-body h2 { color:var(--resume-accent); font-size:1.13em; font-weight:700; margin-bottom:6px; padding-bottom:3px; border-bottom:1px solid #d2d9e0; break-after:avoid; }
.resume-sheet h3 { font-size:1.01em; font-weight:700; break-after:avoid; }
.resume-sheet .resume-date,.resume-sheet .resume-affiliation { font-size:.91em; color:#425069; }
.resume-sheet .resume-record-meta,.resume-sheet .resume-date { break-after:avoid; }
.resume-sheet .resume-record + .resume-record { margin-top:8px; }
.resume-sheet .resume-record-body { margin-top:3px; }
.resume-sheet p + p { margin-top:3px; }
.resume-sheet ul { margin:2px 0 0; padding-left:1.22em; }
.resume-sheet li { margin-bottom:2px; orphans:2; widows:2; }

.resume-sheet .resume-columns { display:grid; align-items:start; gap:18px; }
.resume-sheet .resume-columns > div { min-width:0; }
.resume-sheet .resume-columns-equal,.resume-sheet .resume-columns-foot { grid-template-columns:repeat(2,minmax(0,1fr)); }
.resume-sheet .resume-columns-left { grid-template-columns:minmax(0,1fr) minmax(0,2.05fr); }
.resume-sheet .resume-columns-right { grid-template-columns:minmax(0,2fr) minmax(0,1fr); }
.resume-sheet .resume-columns-foot { border-top:1px solid #d2d9e0; margin-top:var(--resume-gap); }
.resume-format-sidebar-left .resume-columns-left > div:first-child,
.resume-format-sidebar-right .resume-columns-right > div:last-child { background:var(--resume-tint); padding:0 11px 12px; border-radius:3px; margin-top:var(--resume-gap); }
.resume-format-sidebar-left .resume-columns-left > div:first-child section:first-child,
.resume-format-sidebar-right .resume-columns-right > div:last-child section:first-child { margin-top:11px; }
.resume-format-sidebar-right .resume-doc-body > [data-section="summary"] { border-left:3px solid var(--resume-accent); padding-left:11px; }
.resume-format-balanced .resume-columns-equal > div + div { border-left:1px solid #d2d9e0; padding-left:15px; }
.resume-format-skills-first .resume-doc-body > [data-section="skills"] { padding:10px 12px; background:var(--resume-tint); border-top:2px solid var(--resume-accent); }
.resume-format-education-first .resume-doc-body > [data-section="education"] .resume-record { background:var(--resume-tint); padding:8px 11px; border-left:3px solid var(--resume-accent); }
.resume-format-education-first .resume-columns-right > div:last-child { border-top:1px solid #d2d9e0; }
.resume-format-project-first .resume-doc-body > [data-section="projects"] .resume-records { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px; }
.resume-format-project-first .resume-doc-body > [data-section="projects"] .resume-record { margin:0; padding:9px; background:var(--resume-tint); border-top:2px solid var(--resume-accent); }
.resume-format-section-cards .resume-doc-body section { padding:8px 10px; border:1px solid #d2d9e0; border-radius:6px; }
.resume-format-section-cards .resume-doc-body > [data-section="summary"] { background:var(--resume-tint); border-color:var(--resume-tint); }
.resume-format-timeline .resume-records { margin-top:4px; }
.resume-format-timeline .resume-record { position:relative; display:grid; grid-template-columns:minmax(0,7.6em) minmax(0,1fr); gap:2px 15px; padding:2px 0 10px; }
.resume-format-timeline .resume-record + .resume-record { margin-top:0; }
.resume-format-timeline .resume-record::before { content:""; position:absolute; top:0; bottom:0; left:calc(7.6em + 6px); border-left:1px solid #bbc4d2; }
.resume-format-timeline .resume-record::after { content:""; position:absolute; top:.56em; left:calc(7.6em + 4px); height:5px; width:5px; border-radius:50%; background:var(--resume-accent); }
.resume-format-timeline .resume-record-meta { grid-column:2; grid-row:1; }
.resume-format-timeline .resume-date { grid-column:1; grid-row:1; margin:0; padding-right:4px; font-weight:700; }
.resume-format-timeline .resume-record-body { grid-column:2; margin-top:0; }

.resume-style-editorial .resume-doc-header { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,.55fr); align-items:end; gap:10px; border-top:3px solid var(--resume-accent); border-bottom:1px solid var(--resume-accent); padding-top:11px; }
.resume-style-editorial .resume-contact { margin:0; padding-left:11px; border-left:1px solid #bdc8d6; }
.resume-style-editorial .resume-doc-body h2 { font-size:1.27em; font-style:italic; border-bottom:0; padding:0; }
.resume-style-executive .resume-doc-header { display:grid; grid-template-columns:minmax(0,1.4fr) minmax(0,1fr); align-items:center; gap:11px; background:var(--resume-accent); color:white; padding:18px 15px; border:0; }
.resume-style-executive h1,.resume-style-executive .resume-contact { color:white; margin:0; }
.resume-style-executive .resume-contact { justify-self:end; text-align:right; }
.resume-style-executive .resume-doc-body h2 { padding:3px 6px; background:var(--resume-tint); border:0; }
.resume-style-minimal .resume-doc-header { text-align:center; border:0; padding:5px 0 7px; }
.resume-style-minimal h1 { color:#202837; font-weight:500; letter-spacing:.08em; text-transform:uppercase; font-size:2.3em; }
.resume-style-minimal .resume-doc-body h2 { text-transform:uppercase; letter-spacing:.12em; font-size:.91em; border-color:#9ba7b8; }
.resume-style-ledger .resume-doc-header { border:1px solid #a9b5c6; padding:0; }
.resume-style-ledger .resume-identity { padding:10px 12px; }
.resume-style-ledger .resume-contact { display:flex; flex-wrap:wrap; gap:0 12px; padding:6px 12px; margin:0; border-top:1px solid #a9b5c6; background:var(--resume-tint); }
.resume-style-ledger .resume-contact p { margin:0; }
.resume-style-ledger .resume-doc-body h2 { color:#202837; border-top:1px solid #a9b5c6; padding-top:3px; }
.resume-style-ledger .resume-record:not(:first-child) { border-top:1px dotted #c2ccd8; padding-top:6px; }
.resume-style-studio .resume-doc-header { position:relative; padding:13px 14px 13px 19px; background:var(--resume-tint); border:0; border-left:8px solid var(--resume-accent); }
.resume-style-studio h1 { font-size:2.85em; letter-spacing:-.04em; }
.resume-style-studio .resume-doc-body h2 { width:fit-content; border:0; border-left:3px solid var(--resume-accent); padding:0 0 0 6px; }
.resume-style-academic .resume-doc-header { text-align:center; padding:6px 0 9px; border-top:1px solid var(--resume-accent); border-bottom:3px double var(--resume-accent); }
.resume-style-academic h1 { font-weight:400; }
.resume-style-academic .resume-doc-body h2 { text-align:center; border-bottom:3px double #a9b5c6; }
.resume-style-academic .resume-affiliation { font-style:italic; }
.resume-style-technical .resume-doc-header { border-top:4px solid var(--resume-accent); border-bottom:1px dashed #9ba7b8; padding-top:8px; }
.resume-style-technical .resume-headline,.resume-style-technical .resume-doc-body h2,.resume-style-technical .resume-date { font-family:Consolas, monospace; }
.resume-style-technical .resume-doc-body h2 { text-transform:uppercase; letter-spacing:.07em; border-bottom:1px dashed #9ba7b8; }
.resume-style-profile .resume-doc-header { display:grid; grid-template-columns:auto minmax(0,1fr); align-items:center; column-gap:11px; border-bottom:0; padding-bottom:5px; }
.resume-style-profile .resume-initials { display:grid; place-items:center; width:2.65em; height:2.65em; color:white; background:var(--resume-accent); border-radius:50%; font-size:1.58em; font-weight:700; }
.resume-style-profile .resume-contact { grid-column:2; margin-top:3px; }
.resume-style-profile .resume-doc-body h2 { border-bottom:0; border-top:2px solid #d2d9e0; padding-top:4px; }
.resume-style-folio .resume-doc-header { padding:14px 15px; border:1px solid var(--resume-accent); background:var(--resume-tint); }
.resume-style-folio h1 { font-weight:400; }
.resume-style-folio .resume-headline { font-style:italic; }
.resume-style-folio .resume-doc-body h2 { border:0; text-decoration:underline; text-underline-offset:4px; padding-bottom:5px; }
.resume-style-columnist .resume-doc-header { display:grid; grid-template-columns:minmax(0,.52fr) minmax(0,1fr); align-items:center; gap:12px; border-bottom:1px solid var(--resume-accent); padding-top:3px; }
.resume-style-columnist .resume-identity { order:1; border-left:1px solid #bdc8d6; padding-left:12px; }
.resume-style-columnist .resume-contact { grid-row:1; grid-column:1; margin:0; }
.resume-style-columnist .resume-doc-body h2 { font-size:1em; text-transform:uppercase; border-bottom:0; background:var(--resume-tint); padding:4px 6px; }
.resume-style-modern .resume-doc-header { display:flex; align-items:flex-end; flex-wrap:wrap; justify-content:space-between; gap:8px; padding-bottom:9px; border-bottom:4px solid var(--resume-accent); }
.resume-style-modern .resume-contact { max-width:100%; text-align:right; margin:0; }
.resume-style-modern .resume-doc-body h2 { border-bottom:0; border-left:4px solid var(--resume-accent); padding:0 0 0 7px; }
`
