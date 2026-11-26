<template>
    <LIGFilterSection value="grz-filters" :title="$t('ligfinder.filter.grz.title')">
        <div class="space-y-3">
            <section
                v-for="(filter, key) in grz.grzFilters"
                :key="key"
                class="min-w-0 space-y-2"
            >
                <h3 class="break-words text-sm font-semibold text-highlighted">
                    {{ $t(`ligfinder.filter.grz.labels.${key}`) }}
                </h3>
                <div class="range-fields">
                    <UFormField
                        :label="$t('common.minimum')"
                        size="sm"
                        :error="overLimitField === `${key}-min` ? $t('common.maxValue', { max: upperLimit(key, 'min')?.toLocaleString(locale, { minimumFractionDigits: 1 }) }) : undefined"
                        @input="checkLimit($event, key, 'min')"
                    >
                        <UInputNumber
                            v-model="filter.min"
                            class="w-full"
                            :increment="false"
                            :decrement="false"
                            :min="0"
                            :max="upperLimit(key, 'min')"
                            :step="grz.isRatioFilter(key) ? 0.01 : 1"
                            :format-options="grz.isRatioFilter(key) ? { minimumFractionDigits: 2 } : undefined"
                            @update:model-value="validateAndSet(filter, key)"
                        />
                    </UFormField>
                    <UFormField
                        :label="$t('common.maximum')"
                        size="sm"
                        :error="overLimitField === `${key}-max` ? $t('common.maxValue', { max: upperLimit(key, 'max')?.toLocaleString(locale, { minimumFractionDigits: 1 }) }) : undefined"
                        @input="checkLimit($event, key, 'max')"
                    >
                        <UInputNumber
                            v-model="filter.max"
                            class="w-full"
                            :increment="false"
                            :decrement="false"
                            :min="0"
                            :max="upperLimit(key, 'max')"
                            :step="grz.isRatioFilter(key) ? 0.01 : 1"
                            :format-options="grz.isRatioFilter(key) ? { minimumFractionDigits: 2 } : undefined"
                            @update:model-value="validateAndSet(filter, key)"
                        />
                    </UFormField>
                </div>
            </section>
        </div>
    </LIGFilterSection>
</template>

<script setup lang="ts">
import { nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import LIGFilterSection from "./LIGFilterSection.vue";
import { useGrzStore } from "../../store/ligfinder/grz";

type RangeBound = "min" | "max";

const grz = useGrzStore();
const { locale } = useI18n();
const validationInProgress = ref(false);
const overLimitField = ref<string | null>(null);

function upperLimit(key: string, bound: RangeBound): number | undefined {
    if (!grz.isRatioFilter(key)) return undefined;
    return bound === "min" ? 0.99 : 1;
}

// UInputNumber only updates v-model on blur or Enter, so the typed text is read from the input event.
function checkLimit(event: Event, key: string, bound: RangeBound): void {
    const limit = upperLimit(key, bound);
    if (limit === undefined || !(event.target instanceof HTMLInputElement)) return;
    const text = event.target.value;
    const value = Number(locale.value === "de" ? text.replace(",", ".") : text.replace(/,/g, ""));
    const field = `${key}-${bound}`;
    if (value > limit) overLimitField.value = field;
    else if (overLimitField.value === field) overLimitField.value = null;
}

function validateRangeInput(range: { min: number; max: number }, rangeKey: string): void {
    if (validationInProgress.value) return;
    validationInProgress.value = true;
    let min = range.min ?? 0;
    let max = range.max ?? 0;
    if (min > max && min !== 0 && max !== 0) {
        [min, max] = [max, min];
    }
    nextTick(() => {
        grz.grzFilters[rangeKey] = { min, max };
        validationInProgress.value = false;
    }).catch(() => {
        validationInProgress.value = false;
    });
}

function validateAndSet(filter: { min: number; max: number }, key: string): void {
    validateRangeInput(filter, key);
}
</script>

<style scoped>
.range-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
    gap: 0.5rem;
}
</style>
