// Typst helpers available in every equation on the site (see build.py).
// Add your own like LaTeX \newcommand: #let name(x) = ...

// \boxed{...}: frame a key result.
#let boxed(body) = box(stroke: 0.5pt, inset: (x: 0.3em, y: 0.35em), $display(body)$)
