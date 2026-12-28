import type { EstimateStep } from '@souzu/core'
import { ref } from 'vue'

// What an item on this board can be estimated at (D236); empty when it does not estimate, and
// then nothing about estimates is shown.
export const estimates = ref<readonly EstimateStep[]>([])
