/* eslint "@typescript-eslint/indent": "off" */
/* eslint "no-tabs": "off" */
import { defineStore, acceptHMRUpdate } from "pinia";
import { ref, shallowRef } from "vue";
import { type GeoServerFeatureType } from "../api/geoserver";
import { type SourceSpecification, type AddLayerObject } from "maplibre-gl";
import { generateDistinctHexColors, getRandomHexColor, isNullOrEmpty } from "../../core/helpers/functions";
import { type FeatureCollection } from "geojson";
import type { LigfinderFilterSnapshot } from "../ligfinder/result";
import { useToast } from "../../core/helpers/toast";
import { useI18n } from "vue-i18n";
export interface LayerStyleOptions {
	paint?: Record<string, unknown>;
	layout?: Record<string, unknown>;
	minzoom?: number;
	maxzoom?: number;
	visibility?: "none"|"visible"
}
export interface LayerStyleListItem {
	options: LayerStyleOptions;
	name: string;
	type: MapLibreLayerTypes;
}
export interface CustomAddLayerObject {
	id: string;
	source: string;
	sourceType: "geojson"|"geoserver";
	type: MapLibreLayerTypes;
	"source-layer"?: string;
	paint?: Record<string, unknown>;
	layout?: Record<string, unknown>;
	filterLayer?: boolean;
	filterLayerData?: FeatureCollection
	displayName?: string,
	showOnLayerList?: boolean,
	clustered?: boolean,
	keepOnTop?: boolean,
	companionLayerIds?: string[],
	/** The LIG-Finder filter that produced this layer; set only on layers saved from the result table. */
	filterSnapshot?: LigfinderFilterSnapshot
}
export interface LayerObjectWithAttributes extends CustomAddLayerObject {
	details?: GeoServerFeatureType;
}
type SourceType = "geojson"|"geoserver"
export type MapLibreLayerTypes = "fill" | "line" | "symbol" | "circle" | "heatmap" | "fill-extrusion" | "raster" | "hillshade" | "background";

export const useMapStore = defineStore("map", () => {
	const toast = useToast();
	const { t } = useI18n();
	const map = shallowRef<any>();
	const layersOnMap = ref<LayerObjectWithAttributes[]>([]);
	const parcelDataStyles = ref<LayerStyleListItem[]>([])
	/**
	 * Bumped whenever MapLibre fires `styledata` (e.g., after setPaintProperty / setLayoutProperty / addLayer).
	 * Reactive consumers reference this to re-read paint/layout values that are not otherwise reactive.
	 */
	const paintVersion = ref<number>(0)
	/**
	 * Asynchronously adds a new data source to Maplibre map sources. The source can be either GeoJSON data or a Geoserver vector tile source.
	 * @param {SourceType} sourceType - Specifies the type of the data source; either "geojson" or "geoserver".
	 * @param {string} identifier - The unique identifier for the source to add.
	 * @param {boolean} isFilterLayer - If true, the source is tagged as user-drawn data, which can be used as a filter layer for geometry filtering.
	 * @param {string} [workspaceName] - The workspace name for the Geoserver source. Required only for Geoserver sources.
	 * @param {GeoServerFeatureType} [layer] - The layer details. Required only for Geoserver sources.
	 * @param {FeatureCollection} [geoJSONSrc] - The GeoJSON data for the source. Required only for GeoJSON sources.
	 * @param {boolean} [clustered] - If true, the source is clustered. Default is false. Only possible for GeoJSON sources.
	 * @returns {Promise<SourceSpecification>} A promise that resolves to the added source specification if successful, or rejects with an error.
	 * @throws {Error} Throws an error if the map is not initialized, if required parameters are missing, or if adding the source fails.
	 */
	async function addMapDataSource(
		sourceType: SourceType,
		identifier: string,
		isFilterLayer: boolean,
		workspaceName?: string,
		layer?: GeoServerFeatureType,
		geoJSONSrc?: FeatureCollection,
		clustered?: boolean
	): Promise<SourceSpecification> {
		if (isNullOrEmpty(map.value)) {
			throw new Error(t("map.errors.pinia.noMapToAddSource"));
		}
		if (identifier === "") {
			throw new Error(t("map.errors.pinia.identifierRequiredToAddSource"));
		}
		if (sourceType === "geoserver") {
			if (layer === undefined) {
				throw new Error(t("map.errors.pinia.layerInfoRequired"));
			}
			if (workspaceName === undefined || workspaceName === "") {
				throw new Error(t("map.errors.pinia.workspaceRequired"));
			}
			map.value.addSource(identifier, {
				type: "vector",
				tiles: [
					`${import.meta.env.VITE_AGORA_API_BASE_URL}/geoserver/gwc/service/wmts
					?REQUEST=GetTile&SERVICE=WMTS&VERSION=1.0.0
					&LAYER=${workspaceName}:${layer.featureType.name}
					&STYLE=
					&TILEMATRIX=EPSG:900913:{z}
					&TILEMATRIXSET=EPSG:900913
					&TILECOL={x}
					&TILEROW={y}
					&format=application/vnd.mapbox-vector-tile`,
				],
			});
		}
		if (sourceType === "geojson") {
			if (geoJSONSrc === undefined) {
				throw new Error(t("map.errors.pinia.geojsonRequired"));
			}
			const sourceIdentifier = isFilterLayer ? "drawn-"+identifier : identifier
			map.value.addSource(sourceIdentifier, {
				type:"geojson",
				data: geoJSONSrc,
				...((clustered ?? false) ? { cluster: true, clusterMaxZoom: 16, clusterRadius: 100 } : {}),
			})
		}
		const addedSource = map.value.getSource(sourceType === "geojson" ? isFilterLayer ? "drawn-"+identifier : identifier : identifier);
		if (addedSource !== undefined) {
			return addedSource as SourceSpecification;
		} else {
			throw new Error(t("map.errors.pinia.sourceAddFailed", { identifier }));
		}
	}
	/**
	 * Asynchronously deletes a data source from the Maplibre map.
	 * @param {string} identifier - The unique identifier for the source to delete.
	 * @returns {Promise<void>} A promise that resolves if the source is successfully deleted, or rejects with an error.
	 * @throws {Error} Throws an error if the map is not initialized or if the source cannot be found.
	 */
		async function deleteMapDataSource(identifier: string): Promise<void> {
			await new Promise<void>((resolve, reject) => {
			if (isNullOrEmpty(map.value)) {
				reject(new Error(t("map.errors.pinia.noMapToDeleteSource")));
				return;
			}
			const source = map.value.getSource(identifier);
			if (source === undefined) {
				reject(new Error(t("map.errors.pinia.sourceNotFound", { identifier })));
				return;
			}
			map.value.removeSource(identifier);
			console.log(`Source ${identifier} deleted successfully`);
			resolve();
			});
		}
	/**
	 * Asynchronously adds a new layer to a Maplibre map based on the provided parameters. This function supports adding
	 * layers from GeoServer or GeoJSON data sources. It allows for customization of the layer's appearance through
	 * Maplibre style options and can tag layers as filter layers for geometry filtering.
	 *
	 * @param {SourceType} sourceType - Specifies the type of the data source for the layer; either "geojson" or "geoserver".
	 * @param {string} identifier - A unique identifier for the layer. This ID is used for adding, accessing, and manipulating the layer within the map instance.
	 * @param {MapLibreLayerTypes} layerType - The type of the layer, determining how the source data is rendered (e.g., "circle", "line", "fill").
	 * @param {LayerStyleOptions} [layerStyle] - Optional style options for customizing the appearance of the layer according to Maplibre's style specification.
	 * @param {GeoServerFeatureType} [geoserverLayerDetails] - Required for GeoServer sourced layers; includes details necessary for attribute listing.
	 * @param {string} [sourceLayer] - Specifies the target layer within a vector tile source. Required for vector tile sources containing multiple layers.
	 * @param {FeatureCollection} [geoJSONSrc] - GeoJSON data for the layer. Required if the source type is "geojson" and isFilterLayer is true.
	 * @param {boolean} [isFilterLayer=false] - If true, marks the layer as a filter layer, which can be used for geometry filtering. Default is false.
	 * @param {string} [displayName] - Optional display name for the layer, used for UI purposes.
	 * @param {string} [sourceIdentifier] - Optional source identifier if the source is already added to the map.
	 * @param {boolean} [showOnLayerList=true] - If true, the layer will be shown in the layer list UI. Default is true.
	 * @returns {Promise<any|undefined>} A promise that resolves with the added layer object if the addition is successful, or rejects with an error message if it fails.
	 * @throws {Error} Throws an error if the map is not initialized, if required parameters are missing, or if the layer cannot be added.
	 */
	async function addMapLayer(
		sourceType: SourceType,
		identifier: string,
		layerType: MapLibreLayerTypes,
		layerStyle?: LayerStyleOptions,
		geoserverLayerDetails?: GeoServerFeatureType,
		sourceLayer?: string,
		geoJSONSrc?: FeatureCollection,
		isFilterLayer: boolean = false,
		displayName?: string,
		sourceIdentifier?: string,
		showOnLayerList: boolean = true,
		clustered: boolean = false,
		keepOnTop: boolean = false
	): Promise<any | undefined> {
		if (isNullOrEmpty(map.value)) {
			throw new Error(t("map.errors.pinia.noMapToAddLayer"));
		}
		if (identifier === "") {
			throw new Error(t("map.errors.pinia.identifierRequiredToAddLayer"));
		}
		// Additional validation for geoserver source type
		if (sourceType === "geoserver" && geoserverLayerDetails === undefined) {
			throw new Error(t("map.errors.pinia.layerDetailsRequired"));
		}
		// Additional validation for geojson source type
		if (sourceType === "geojson" && geoJSONSrc === undefined) {
			throw new Error(t("map.errors.pinia.geojsonRequired"));
		}

		let styling;
		if (layerType === "circle" && sourceType === "geojson" && clustered) {
			let clusterColors = []
			if (identifier === "parliament_database") {
				clusterColors = ["#B5AE1F", "#B5431F", "#1FB58F", "#AF89B6"];
			} else if (identifier === "elbe_wochenblatt") {
				clusterColors = ["#B5701F", "#AF51B7", "#63B51F", "#B86A74"];
			} else {
				clusterColors = generateDistinctHexColors(4);
			}
			styling = {
				paint: {
					"circle-color": [
						"case",
						["has", "point_count"],
						[
							"step",
							["get", "point_count"],
							clusterColors[0], // Small clusters
							100, clusterColors[1], // Medium clusters
							750, clusterColors[2] // Large clusters
						],
						clusterColors[3] // Unclustered points
					],
					"circle-radius": [
						"case",
						["has", "point_count"],
						[
							"step",
							["get", "point_count"],
							20,
							100, 30,
							750, 40
						],
						10
					],
					"circle-stroke-width": 1,
					"circle-stroke-color": "#000"
				}
			};
		} else {
			styling = generateStyling(layerType, layerStyle);
		}
		let source;
		if (sourceIdentifier !== undefined) {
			source = sourceIdentifier;
		} else if (sourceType === "geojson") {
			source = isFilterLayer ? `drawn-${identifier}` : identifier;
		} else {
			source = identifier;
		}
		const layerObject: CustomAddLayerObject = {
			id: identifier,
			source,
			sourceType,
			type: layerType,
			showOnLayerList,
			keepOnTop,
			...styling,
			// Conditional properties
			...(sourceLayer !== undefined && sourceLayer !== "" ? { "source-layer": sourceLayer } : {}),
			...(isFilterLayer ? { filterLayer: isFilterLayer, filterLayerData: geoJSONSrc } : geoJSONSrc !== undefined ? { filterLayerData: geoJSONSrc } : {}),
			...(displayName !== undefined && displayName !== "" ? { displayName } : {}),
			...(clustered ? { clustered } : {})
		};
		// add layer object to map; if this is a regular layer and helper (keepOnTop) layers exist,
		// place it below the first keepOnTop layer so helpers stay on top.
		let insertBeforeId: string | undefined;
		if (!keepOnTop) {
			const firstKeepOnTop = layersOnMap.value.find(l => l.keepOnTop === true);
			if (firstKeepOnTop !== undefined && map.value.getLayer(firstKeepOnTop.id) !== undefined) {
				insertBeforeId = firstKeepOnTop.id;
			}
		}
		map.value.addLayer(layerObject as AddLayerObject, insertBeforeId);
		if (map.value.getLayer(identifier) === undefined) {
			throw new Error(t("map.errors.pinia.layerAddFailed", { identifier }));
		}
		if (sourceType === "geoserver") {
			(layerObject as LayerObjectWithAttributes).details = geoserverLayerDetails;
		}
		if (insertBeforeId !== undefined) {
			const beforeIndex = layersOnMap.value.findIndex(l => l.id === insertBeforeId);
			if (beforeIndex !== -1) {
				layersOnMap.value.splice(beforeIndex, 0, layerObject as LayerObjectWithAttributes);
			} else {
				add2MapLayerList(layerObject as LayerObjectWithAttributes);
			}
		} else {
			add2MapLayerList(layerObject as LayerObjectWithAttributes);
		}
		return await Promise.resolve(map.value.getLayer(identifier));
	}
	/**
	 * Asynchronously deletes a layer from the Maplibre map.
	 * @param {string} identifier - The unique identifier for the layer to delete.
	 * @returns {Promise<void>} A promise that resolves if the layer is successfully deleted, or rejects with an error.
	 * @throws {Error} Throws an error if the map is not initialized or if the layer cannot be found.
	 */
		async function deleteMapLayer(identifier: string): Promise<void> {
			await new Promise<void>((resolve, reject) => {
			if (isNullOrEmpty(map.value)) {
				reject(new Error(t("map.errors.pinia.noMapToDeleteLayer")));
				return;
			}
			const layer = map.value.getLayer(identifier);
			if (layer === undefined) {
				reject(new Error(t("map.errors.pinia.layerNotFound", { identifier })));
				return;
			}
			try {
				const layerRecord = layersOnMap.value.find(l => l.id === identifier);
				layerRecord?.companionLayerIds?.forEach(cid => {
					if (map.value.getLayer(cid) !== undefined) {
						map.value.removeLayer(cid);
					}
				});
				map.value.removeLayer(identifier);
				removeFromMapLayerList(identifier);
				resolve();
			} catch (error) {
				reject(error);
			}
			});
		}
	/**
	 * Generates the styling object for a MapLibre layer based on the specified layer type and optional custom style options.
	 * If custom style options are provided and include a 'paint' property, those styles are used directly.
	 * Otherwise, a default paint object is created based on the layer type.
	 *
	 * @param {MapLibreLayerTypes} layerType - The type of the MapLibre layer for which the styling is generated. This is used to determine the default styling if custom styling is not provided or lacks a 'paint' property.
	 * @param {LayerStyleOptions} [layerStyle] - Optional custom style options for the layer. If this includes a 'paint' property, it will be used as the styling; otherwise, default styling based on the layer type will be generated.
	 * @returns {LayerStyleOptions} The styling object for the MapLibre layer, which includes a 'paint' property among possible others, determined by the input parameters.
	 */
	function generateStyling(layerType: MapLibreLayerTypes, layerStyle?: LayerStyleOptions): LayerStyleOptions {
		let styling: LayerStyleOptions = {};
		const defaultPaint = createRandomPaintObj(layerType);
		styling = layerStyle !== undefined ? JSON.parse(JSON.stringify(layerStyle)) : {};
		if (layerStyle?.paint === undefined) {
			styling.paint = defaultPaint;
		}
		return styling;
	}
	/**
	 * Adds layers on map to a layerlist for layer listing
	 * @param layerObject detailed layer information
	 */
	function add2MapLayerList(layerObject: LayerObjectWithAttributes): void {
		layersOnMap.value.push(layerObject);
	}
	/**
	 * Removes a layer from the layersOnMap list based on its identifier.
	 * @param {string} identifier - The unique identifier for the layer to remove.
	 * @throws {Error} Throws an error if the layer cannot be found in the list.
	 */
	function removeFromMapLayerList(identifier: string): void {
		const index = layersOnMap.value.findIndex(layer => layer.id === identifier);
		if (index !== -1) {
		layersOnMap.value.splice(index, 1);
		toast.add({ severity: "success", summary: "Success", detail: `Layer ${identifier} removed successfully`, life: 3000 });
		} else {
		throw new Error(t("map.errors.pinia.layerNotInList", { identifier }));
		}
	}
	/**
	 * Removes a layer from the layersOnMap list by its ID (without error if not found).
	 * @param {string} layerId - The unique identifier for the layer to remove.
	 */
	function removeFromLayerList(layerId: string): void {
		layersOnMap.value = layersOnMap.value.filter(
			(layer) => layer.id !== layerId
		);
	}
	/**
	 * Creates a random paint object for a given MapLibre layer type.
	 * @param {MapLibreLayerTypes} type - The type of the MapLibre layer.
	 * @returns {Record<string, any>} The paint object for the layer.
	 */
	function createRandomPaintObj(
		type: MapLibreLayerTypes
	): Record<string, any> {
		const color = getRandomHexColor();
		switch (type) {
			case "circle":
				return {
					"circle-color": color,
					"circle-opacity": 1,
					"circle-radius": 8,
				};
			case "fill":
				return {
					"fill-color": color,
					"fill-opacity": 0.6,
					"fill-outline-color": "#000000",
				};
			case "line":
				return {
					"line-color": color,
					"line-opacity": 1,
					"line-width": 3,
				};
			default:
				return {
					"heatmap-color": color,
					"heatmap-opacity": 1,
					"heatmap-radius": 20,
				};
		}
	}
	/**
	 * Converts a geometry type string to a MapLibreLayerTypes value.
	 * @param {string} geometry - The geometry type string.
	 * @returns {MapLibreLayerTypes} The corresponding MapLibre layer type.
	 */
	function geometryConversion(geometry: string): MapLibreLayerTypes {
		if (geometry === "Point" || geometry === "MultiPoint") {
			return "circle";
		}
		if (geometry === "LineString" || geometry === "MultiLineString" || geometry === "LinearRing") {
			return "line";
		}
		if (
			geometry === "Polygon" ||
			geometry === "MultiPolygon" ||
			geometry === "Geometry"
		) {
			return "fill";
		} else {
			return "heatmap";
		}
	}
	/**
	 * Returns the reorderable visible layers in top-to-bottom order (as shown in the sidebar).
	 * Excludes hidden layers (showOnLayerList === false) and pinned helper layers (keepOnTop === true).
	 */
	function getReorderableVisibleLayersTopToBottom(): LayerObjectWithAttributes[] {
		return layersOnMap.value
			.filter(layer => layer.showOnLayerList !== false && layer.keepOnTop !== true)
			.slice()
			.reverse();
	}
	/**
	 * Computes the MapLibre `beforeId` to use when moving a layer to the given top-visible index.
	 * If dropping at the top of the user-visible stack, returns the first keepOnTop helper layer's id
	 * so the moved layer slides just under the helper stack.
	 */
	function getMapLibreBeforeIdForVisibleMove(
		layers: LayerObjectWithAttributes[],
		targetVisibleTopIndex: number
	): string | undefined {
		if (targetVisibleTopIndex <= 0) {
			const firstKeepOnTop = layersOnMap.value.find(l => l.keepOnTop === true);
			return firstKeepOnTop?.id;
		}
		const above = layers[targetVisibleTopIndex - 1];
		return above?.id;
	}
	/**
	 * Calls map.moveLayer once with a single beforeId.
	 */
	function moveMapLibreLayer(id: string, beforeId: string | undefined): void {
		if (isNullOrEmpty(map.value)) return;
		try {
			map.value.moveLayer(id, beforeId);
		} catch (error) {
			console.error("moveMapLibreLayer failed", error);
		}
	}
	/**
	 * Mirrors the move in the local `layersOnMap` array.
	 * `layersOnMap` is bottom-to-top; `beforeId` points to the layer immediately above the moved layer in MapLibre.
	 */
	function moveLayerInState(id: string, beforeId: string | undefined): void {
		const fromIndex = layersOnMap.value.findIndex(l => l.id === id);
		if (fromIndex === -1) return;
		const [moved] = layersOnMap.value.splice(fromIndex, 1);
		if (beforeId === undefined) {
			layersOnMap.value.push(moved);
			return;
		}
		const beforeIndex = layersOnMap.value.findIndex(l => l.id === beforeId);
		if (beforeIndex === -1) {
			layersOnMap.value.push(moved);
			return;
		}
		layersOnMap.value.splice(beforeIndex, 0, moved);
	}
	/**
	 * Reorders a visible layer to the given top-to-bottom index (as shown in the sidebar).
	 * Moves the layer and any companion layers (e.g. cluster count symbols) together
	 * so they remain stacked on top of the parent.
	 */
	function reorderVisibleMapLayer(identifier: string, targetVisibleTopIndex: number): void {
		const visible = getReorderableVisibleLayersTopToBottom();
		const filtered = visible.filter(l => l.id !== identifier);
		const beforeId = getMapLibreBeforeIdForVisibleMove(filtered, targetVisibleTopIndex);
		moveMapLibreLayer(identifier, beforeId);
		const parent = layersOnMap.value.find(l => l.id === identifier);
		// Move each companion to the same beforeId after the parent moves;
		// each subsequent move slots the companion just above what was placed last,
		// preserving the original companion order on top of the parent.
		parent?.companionLayerIds?.forEach(cid => {
			if (map.value?.getLayer(cid) !== undefined) {
				moveMapLibreLayer(cid, beforeId);
			}
		});
		moveLayerInState(identifier, beforeId);
	}
	/**
	 * Adds a child layer attached to a parent layer (e.g. cluster count symbols on a circle layer).
	 * Companions are added to the MapLibre map but NOT to the sidebar's layersOnMap list;
	 * they are placed immediately above the parent and move with it during reorder/delete.
	 */
	function addCompanionLayer(parentId: string, layerSpec: AddLayerObject): void {
		if (isNullOrEmpty(map.value)) return;
		const parent = layersOnMap.value.find(l => l.id === parentId);
		if (parent === undefined) {
			console.warn(`addCompanionLayer: parent layer "${parentId}" not found`);
			return;
		}
		// Determine where to insert: just above the parent. The "layer above parent" in the
		// MapLibre stack is the layer at parent's index + 1 in layersOnMap (which is bottom-to-top).
		const parentIndex = layersOnMap.value.findIndex(l => l.id === parentId);
		const aboveLayer = parentIndex >= 0 ? layersOnMap.value[parentIndex + 1] : undefined;
		const insertBeforeId = aboveLayer?.id;
		map.value.addLayer(layerSpec, insertBeforeId);
		if (parent.companionLayerIds === undefined) parent.companionLayerIds = [];
		if (!parent.companionLayerIds.includes(layerSpec.id)) {
			parent.companionLayerIds.push(layerSpec.id);
		}
	}
	return {
		map,
		layersOnMap,
		addMapDataSource,
		deleteMapDataSource,
		addMapLayer,
		deleteMapLayer,
		geometryConversion,
		removeFromLayerList,
		parcelDataStyles,
		reorderVisibleMapLayer,
		getReorderableVisibleLayersTopToBottom,
		addCompanionLayer,
		paintVersion
	};
});
/* eslint-disable */
if (import.meta.hot) {
	import.meta.hot.accept(acceptHMRUpdate(useMapStore, import.meta.hot));
}
