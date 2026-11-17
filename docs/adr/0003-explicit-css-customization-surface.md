# An explicit compatibility surface for user CSS

User CSS may change Citadelle's colors, typography, spacing and layout, including hiding elements. We guarantee compatibility only for documented appearance variables and dedicated selectors for major UI parts and states; other DOM selectors remain usable without that guarantee. This balances useful customization with the ability to restructure components, instead of freezing the entire DOM or limiting users to theme variables alone.

Renaming a supported variable or selector retains the old name as an alias. The precise inventory is documented during implementation and updated once stage 2 is complete.
