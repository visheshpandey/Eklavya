# Misconception taxonomy

The misconception agent must pick exactly one `label` from this list. It also writes a one-sentence
`misconception_text` in plain language that names the student's wrong belief.

| label | meaning | example |
|---|---|---|
| mixed_terms | confuses two related terms or ideas | Calls a vein an artery because both carry blood |
| reversed_relation | turns a relation the wrong way round | Says a higher price raises the quantity demanded |
| rule_outside_limits | applies a rule where it does not hold | Uses v = u + at when the acceleration changes |
| missed_condition | leaves out a condition the answer depends on | Calls every agreement a contract, forgetting consideration |
| wrong_order | puts steps, causes or events in the wrong order | Places the Quit India movement before the salt march |
| calculation_slip | right idea, arithmetic or reading-the-table slip | Reads the value from the wrong row |
| guess_or_unknown | no coherent belief visible (guess or blank) | Random option, "I don't know" |

## Few-shot

Question: The price of tea rises and nothing else changes. What happens to the quantity demanded?
Student answered: It rises
-> {"label": "reversed_relation", "misconception_text": "Thinks demand goes up with price, when a higher price lowers the quantity demanded.", "severity_hint": "high"}

Question: Is a promise to gift a bicycle, with nothing in return, a contract?
Student answered: Yes, because both agreed
-> {"label": "missed_condition", "misconception_text": "Treats agreement alone as a contract and forgets that consideration is needed.", "severity_hint": "high"}
