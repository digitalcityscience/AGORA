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
                        :error="limitErrorMessage(key, 'min')"
                        @beforeinput="blockValueAboveLimit($event, key, 'min')"
                        @focusout="clearLimitError(key, 'min')"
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
                        :error="limitErrorMessage(key, 'max')"
                        @beforeinput="blockValueAboveLimit($event, key, 'max')"
                        @focusout="clearLimitError(key, 'max')"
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
const { t, locale } = useI18n();
const validationInProgress = ref(false);
/** The field ("<key>-<bound>") whose last keystroke was blocked for going above its limit. */
const limitErrorField = ref<string | null>(null);

/**
 * Returns the highest value a GRZ input accepts. Ratio filters are limited to 0.99 for the
 * minimum and 1 for the maximum; the area filter has no upper limit.
 * @param key - The GRZ filter key.
 * @param bound - Whether the input is the minimum or the maximum field.
 * @returns The upper limit, or undefined when the field has none.
 */
function upperLimit(key: string, bound: RangeBound): number | undefined {
    if (!grz.isRatioFilter(key)) return undefined;
    return bound === "min" ? 0.99 : 1;
}

/**
 * Parses the text of a number input as typed in the current locale.
 * @param text - The raw input text.
 * @returns The parsed number, or null when the text is not a complete number yet.
 */
function parseTypedNumber(text: string): number | null {
    const compact = text.replace(/\s/g, "");
    const normalized = locale.value === "de"
        ? compact.replace(/\./g, "").replace(",", ".")
        : compact.replace(/,/g, "");
    if (normalized === "" || normalized === "." || normalized === "-") return null;
    const value = Number(normalized);
    return Number.isNaN(value) ? null : value;
}

/**
 * Cancels a keystroke or paste that would put a GRZ input above its upper limit and
 * shows the limit below the field. Runs before the text changes, so the value never appears.
 * @param event - The beforeinput event bubbling up from the number input.
 * @param key - The GRZ filter key.
 * @param bound - Whether the input is the minimum or the maximum field.
 */
function blockValueAboveLimit(event: InputEvent, key: string, bound: RangeBound): void {
    const limit = upperLimit(key, bound);
    if (limit === undefined || event.isComposing || !event.inputType.startsWith("insert")) return;
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const inserted = event.data ?? event.dataTransfer?.getData("text") ?? "";
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    const nextValue = parseTypedNumber(target.value.slice(0, start) + inserted + target.value.slice(end));
    if (nextValue !== null && nextValue > limit) {
        event.preventDefault();
        limitErrorField.value = `${key}-${bound}`;
    } else {
        clearLimitError(key, bound);
    }
}

/**
 * Hides the limit message of a field.
 * @param key - The GRZ filter key.
 * @param bound - Whether the input is the minimum or the maximum field.
 */
function clearLimitError(key: string, bound: RangeBound): void {
    if (limitErrorField.value === `${key}-${bound}`) limitErrorField.value = null;
}

/**
 * Returns the limit message for a field while its last keystroke was blocked.
 * @param key - The GRZ filter key.
 * @param bound - Whether the input is the minimum or the maximum field.
 * @returns The message, or undefined when the field has no blocked input.
 */
function limitErrorMessage(key: string, bound: RangeBound): string | undefined {
    const limit = upperLimit(key, bound);
    if (limit === undefined || limitErrorField.value !== `${key}-${bound}`) return undefined;
    const formattedLimit = new Intl.NumberFormat(locale.value, { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(limit);
    return t("common.maxValue", { max: formattedLimit });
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
