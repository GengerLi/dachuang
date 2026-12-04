(function () {
    var LOCAL_CONFIG_KEY = 'reid_platform_amap_config_v1';
    var DEFAULT_CONFIG = {
        key: '',
        securityJsCode: '',
        scenicName: '乌鲁木齐红山公园景区',
        city: '乌鲁木齐市',
        center: [87.60435, 43.80815],
        zoom: 16
    };

    var TONE_STYLES = {
        danger: {
            stroke: '#c24657',
            fill: '#c24657',
            fillOpacity: 0.24,
            activeFillOpacity: 0.36
        },
        warning: {
            stroke: '#d18c21',
            fill: '#d18c21',
            fillOpacity: 0.22,
            activeFillOpacity: 0.34
        },
        info: {
            stroke: '#3f5fc8',
            fill: '#3f5fc8',
            fillOpacity: 0.18,
            activeFillOpacity: 0.3
        },
        neutral: {
            stroke: '#667085',
            fill: '#667085',
            fillOpacity: 0.16,
            activeFillOpacity: 0.28
        }
    };

    var CAMERA_STATUS_LABELS = {
        normal: '正常',
        attention: '拥挤',
        warning: '预警',
        offline: '离线'
    };

    var cachedServerConfig = null;
    var serverConfigPromise = null;
    var sdkLoadPromise = null;
    var loadedSdkKey = '';

    function trimString(value) {
        return typeof value === 'string' ? value.trim() : '';
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatDisplayTime(value) {
        if (!value) {
            return '未记录';
        }

        var date = new Date(value);
        if (Number.isNaN(date.getTime())) {
            return String(value);
        }

        return date.toLocaleString('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        });
    }

    function readUrlConfig() {
        var params = new URLSearchParams(window.location.search || '');
        return {
            key: trimString(params.get('amapKey') || ''),
            securityJsCode: trimString(params.get('amapSecurity') || '')
        };
    }

    function getLocalConfig() {
        try {
            var raw = localStorage.getItem(LOCAL_CONFIG_KEY);
            if (!raw) {
                return { key: '', securityJsCode: '' };
            }

            var parsed = JSON.parse(raw);
            return {
                key: trimString(parsed && parsed.key),
                securityJsCode: trimString(parsed && parsed.securityJsCode)
            };
        } catch (error) {
            return { key: '', securityJsCode: '' };
        }
    }

    function saveLocalConfig(config) {
        var next = {
            key: trimString(config && config.key),
            securityJsCode: trimString(config && config.securityJsCode)
        };

        try {
            if (!next.key && !next.securityJsCode) {
                localStorage.removeItem(LOCAL_CONFIG_KEY);
            } else {
                localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(next));
            }
        } catch (error) {
            console.warn('[amap] 保存本地高德地图配置失败:', error);
        }

        return next;
    }

    function clearLocalConfig() {
        try {
            localStorage.removeItem(LOCAL_CONFIG_KEY);
        } catch (error) {
            console.warn('[amap] 清除本地高德地图配置失败:', error);
        }
    }

    function fetchServerConfig(baseUrl) {
        if (cachedServerConfig) {
            return Promise.resolve(cachedServerConfig);
        }

        if (serverConfigPromise) {
            return serverConfigPromise;
        }

        var normalizedBase = trimString(baseUrl || '').replace(/\/+$/, '');
        var urls = ['/api/config/map'];

        if (normalizedBase && normalizedBase !== window.location.origin.replace(/\/+$/, '')) {
            urls.push(normalizedBase + '/api/config/map');
        }

        serverConfigPromise = (function tryFetch(index) {
            if (index >= urls.length) {
                return Promise.resolve(null);
            }

            return fetch(urls[index], {
                method: 'GET',
                headers: { Accept: 'application/json' }
            }).then(function (response) {
                if (!response.ok) {
                    return tryFetch(index + 1);
                }

                return response.json().then(function (payload) {
                    if (payload && payload.amap) {
                        cachedServerConfig = payload.amap;
                        return cachedServerConfig;
                    }
                    return tryFetch(index + 1);
                });
            }).catch(function () {
                return tryFetch(index + 1);
            });
        }(0)).finally(function () {
            serverConfigPromise = null;
        });

        return serverConfigPromise;
    }

    function resolveConfig(options) {
        var opts = options || {};
        var urlCfg = readUrlConfig();
        var localCfg = getLocalConfig();

        return fetchServerConfig(opts.baseUrl).then(function (serverCfg) {
            var server = serverCfg || {};
            var key = urlCfg.key || localCfg.key || trimString(server.key) || DEFAULT_CONFIG.key;
            var securityJsCode = urlCfg.securityJsCode || localCfg.securityJsCode || trimString(server.securityJsCode) || DEFAULT_CONFIG.securityJsCode;
            var source = urlCfg.key
                ? 'url'
                : (localCfg.key ? 'local' : (trimString(server.key) ? 'server' : 'default'));

            return {
                key: key,
                securityJsCode: securityJsCode,
                source: source,
                scenicName: trimString(server.scenicName) || DEFAULT_CONFIG.scenicName,
                city: trimString(server.city) || DEFAULT_CONFIG.city,
                center: Array.isArray(server.center) && server.center.length === 2
                    ? server.center
                    : DEFAULT_CONFIG.center.slice(),
                zoom: Number(server.zoom || DEFAULT_CONFIG.zoom)
            };
        });
    }

    function loadAMap(options) {
        return resolveConfig(options).then(function (config) {
            if (!config.key) {
                return Promise.reject(new Error('尚未配置高德地图 Web 端 Key，请在设置页或 javascript/.env 中填写 AMAP_KEY。'));
            }

            if (window.AMap && typeof window.AMap.Map === 'function') {
                return { AMap: window.AMap, config: config };
            }

            if (sdkLoadPromise && loadedSdkKey === config.key) {
                return sdkLoadPromise.then(function (AMap) {
                    return { AMap: AMap, config: config };
                });
            }

            if (config.securityJsCode) {
                window._AMapSecurityConfig = {
                    securityJsCode: config.securityJsCode
                };
            }

            loadedSdkKey = config.key;
            sdkLoadPromise = new Promise(function (resolve, reject) {
                var callbackName = '__reidAmapReady_' + Date.now();
                var script = document.createElement('script');
                var settled = false;
                var timeoutId = setTimeout(function () {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    cleanup();
                    sdkLoadPromise = null;
                    reject(new Error('高德地图 JS API 加载超时，请检查网络连接或 Key 域名白名单配置。'));
                }, 15000);

                function cleanup() {
                    clearTimeout(timeoutId);
                    try {
                        delete window[callbackName];
                    } catch (e) {
                        window[callbackName] = undefined;
                    }
                }

                window[callbackName] = function () {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    cleanup();

                    if (window.AMap && typeof window.AMap.Map === 'function') {
                        resolve(window.AMap);
                    } else {
                        sdkLoadPromise = null;
                        reject(new Error('高德地图 SDK 初始化异常，请检查 Key 是否为 Web 端 (JS API) 类型。'));
                    }
                };

                script.type = 'text/javascript';
                script.async = true;
                script.src = 'https://webapi.amap.com/maps?v=2.0'
                    + '&key=' + encodeURIComponent(config.key)
                    + '&plugin=AMap.HeatMap,AMap.Scale,AMap.ToolBar'
                    + '&callback=' + callbackName;

                script.onerror = function () {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    cleanup();
                    sdkLoadPromise = null;
                    reject(new Error('高德地图脚本加载失败，请检查网络连接或浏览器拦截策略。'));
                };

                document.head.appendChild(script);
            });

            return sdkLoadPromise.then(function (AMap) {
                return { AMap: AMap, config: config };
            });
        });
    }

    function addBaseControls(AMap, map) {
        try {
            if (typeof AMap.Scale === 'function') {
                map.addControl(new AMap.Scale({
                    position: { bottom: '12px', left: '12px' }
                }));
            }
            if (typeof AMap.ToolBar === 'function') {
                map.addControl(new AMap.ToolBar({
                    position: { bottom: '20px', right: '14px' },
                    liteStyle: true
                }));
            }
        } catch (error) {
            console.warn('[amap] 添加地图控件失败:', error);
        }
    }

    function createLayerSwitcher(AMap, map) {
        var satelliteLayer = null;
        var roadNetLayer = null;
        var currentType = 'standard';

        return {
            setMapType: function (type) {
                var nextType = type === 'satellite' ? 'satellite' : 'standard';
                if (nextType === currentType) {
                    return;
                }

                if (nextType === 'satellite') {
                    if (!satelliteLayer && AMap.TileLayer && AMap.TileLayer.Satellite) {
                        satelliteLayer = new AMap.TileLayer.Satellite();
                    }
                    if (!roadNetLayer && AMap.TileLayer && AMap.TileLayer.RoadNet) {
                        roadNetLayer = new AMap.TileLayer.RoadNet();
                    }
                    if (satelliteLayer) {
                        map.add(satelliteLayer);
                    }
                    if (roadNetLayer) {
                        map.add(roadNetLayer);
                    }
                } else {
                    if (satelliteLayer) {
                        map.remove(satelliteLayer);
                    }
                    if (roadNetLayer) {
                        map.remove(roadNetLayer);
                    }
                }

                currentType = nextType;
            },
            getMapType: function () {
                return currentType;
            }
        };
    }

    function buildHeatSamples(zones) {
        var samples = [];
        var offsets = [
            [0, 0, 1.0],
            [0.00028, 0.00018, 0.78],
            [-0.00026, 0.00020, 0.74],
            [0.00022, -0.00022, 0.72],
            [-0.00024, -0.00018, 0.70],
            [0.00048, 0.00004, 0.52],
            [-0.00046, -0.00006, 0.48],
            [0.00005, 0.00038, 0.54],
            [-0.00006, -0.00036, 0.50]
        ];

        (zones || []).forEach(function (zone) {
            if (!Number.isFinite(Number(zone.lng)) || !Number.isFinite(Number(zone.lat))) {
                return;
            }

            var baseLng = Number(zone.lng);
            var baseLat = Number(zone.lat);
            var level = Number(zone.level || 0);

            offsets.forEach(function (offset) {
                samples.push({
                    lng: Number((baseLng + offset[0]).toFixed(6)),
                    lat: Number((baseLat + offset[1]).toFixed(6)),
                    count: Math.max(8, Math.round(level * offset[2]))
                });
            });
        });

        return samples;
    }

    function createZoneBadgeHtml(zone, isActive) {
        var tone = zone.tone || 'info';
        return [
            '<div class="reid-map-zone-pill is-' + escapeHtml(tone) + (isActive ? ' is-active' : '') + '">',
            '  <span class="reid-map-zone-dot"></span>',
            '  <strong class="reid-map-zone-name">' + escapeHtml(zone.shortName || zone.name) + '</strong>',
            '  <span class="reid-map-zone-level">' + escapeHtml(zone.level) + '%</span>',
            '</div>'
        ].join('');
    }

    function createCameraMarkerHtml(camera) {
        var level = camera.online === false ? 'offline' : (camera.level || 'normal');
        return [
            '<div class="reid-map-camera-pin is-' + escapeHtml(level) + '" title="' + escapeHtml(camera.name) + '">',
            '  <i class="fas fa-video"></i>',
            '</div>'
        ].join('');
    }

    function createCameraInfoHtml(camera) {
        var statusText = camera.online === false ? '离线' : (CAMERA_STATUS_LABELS[camera.level] || '在线');
        var levelClass = camera.online === false ? 'offline' : (camera.level || 'normal');

        return [
            '<div class="reid-map-info-card">',
            '  <div class="reid-map-info-head">',
            '    <strong>' + escapeHtml(camera.name) + '</strong>',
            '    <span class="reid-map-info-badge is-' + escapeHtml(levelClass) + '">' + escapeHtml(statusText) + '</span>',
            '  </div>',
            '  <div class="reid-map-info-meta">',
            '    <div><span>所属区域：</span>' + escapeHtml(camera.zone) + '</div>',
            '    <div><span>景区点位：</span>' + escapeHtml(camera.parkSpot || camera.zone) + '</div>',
            '    <div><span>实时人数：</span><b>' + escapeHtml(camera.visitors) + ' 人</b></div>',
            '    <div><span>最后帧时间：</span>' + escapeHtml(formatDisplayTime(camera.lastFrameAt)) + '</div>',
            '    <div><span>坐标：</span>' + escapeHtml(camera.coordText || '') + '</div>',
            '  </div>',
            '</div>'
        ].join('');
    }

    function createMonitoringMap(container, options) {
        var opts = options || {};
        var destroyed = false;

        return loadAMap({ baseUrl: opts.baseUrl }).then(function (loaded) {
            if (destroyed || !container) {
                return null;
            }

            var AMap = loaded.AMap;
            var config = loaded.config;
            var map = new AMap.Map(container, {
                zoom: config.zoom || 16,
                center: config.center || DEFAULT_CONFIG.center,
                viewMode: '2D',
                mapStyle: 'amap://styles/normal',
                resizeEnable: true,
                zooms: [13, 19]
            });

            addBaseControls(AMap, map);

            var layerSwitcher = createLayerSwitcher(AMap, map);
            var infoWindow = new AMap.InfoWindow({
                offset: new AMap.Pixel(0, -22),
                closeWhenClickMap: true,
                autoMove: true,
                avoid: [24, 24, 24, 24]
            });

            var heatLayer = null;
            var heatVisible = true;
            var camerasVisible = true;
            var zoneEntries = [];
            var cameraMarkers = [];
            var activeZoneName = '';
            var latestZones = [];

            function ensureHeatLayer(callback) {
                if (destroyed) {
                    return;
                }

                if (heatLayer) {
                    callback(heatLayer);
                    return;
                }

                function initHeat() {
                    if (destroyed || typeof AMap.HeatMap !== 'function') {
                        return;
                    }

                    heatLayer = new AMap.HeatMap(map, {
                        radius: 44,
                        opacity: [0.05, 0.72],
                        gradient: {
                            0.25: '#3f5fc8',
                            0.5: '#2f8f68',
                            0.72: '#f0b429',
                            0.9: '#e05347',
                            1.0: '#c24657'
                        }
                    });
                    callback(heatLayer);
                }

                if (typeof AMap.HeatMap === 'function') {
                    initHeat();
                } else if (typeof AMap.plugin === 'function') {
                    AMap.plugin(['AMap.HeatMap'], initHeat);
                }
            }

            function clearZones() {
                zoneEntries.forEach(function (entry) {
                    map.remove(entry.circle);
                    map.remove(entry.marker);
                });
                zoneEntries = [];
            }

            function clearCameras() {
                cameraMarkers.forEach(function (marker) {
                    map.remove(marker);
                });
                cameraMarkers = [];
            }

            function updateHeatLayer() {
                var samples = buildHeatSamples(latestZones);
                ensureHeatLayer(function (layer) {
                    layer.setDataSet({
                        data: samples,
                        max: 100
                    });
                    if (heatVisible) {
                        layer.show();
                    } else {
                        layer.hide();
                    }
                });
            }

            function highlightZone(zoneName, shouldPan) {
                activeZoneName = zoneName || '';
                var matchedEntry = null;

                zoneEntries.forEach(function (entry) {
                    var isActive = entry.zone.name === activeZoneName;
                    var toneStyle = TONE_STYLES[entry.zone.tone] || TONE_STYLES.info;

                    entry.circle.setOptions({
                        strokeWeight: isActive ? 3 : 1.5,
                        strokeOpacity: isActive ? 0.95 : 0.65,
                        fillOpacity: isActive ? toneStyle.activeFillOpacity : toneStyle.fillOpacity,
                        zIndex: isActive ? 25 : 15
                    });
                    entry.marker.setContent(createZoneBadgeHtml(entry.zone, isActive));
                    entry.marker.setzIndex(isActive ? 120 : 90);

                    if (isActive) {
                        matchedEntry = entry;
                    }
                });

                if (shouldPan && matchedEntry) {
                    map.panTo([matchedEntry.zone.lng, matchedEntry.zone.lat]);
                }
            }

            function fitView() {
                var overlays = [];
                zoneEntries.forEach(function (entry) {
                    overlays.push(entry.circle);
                    overlays.push(entry.marker);
                });
                if (camerasVisible) {
                    cameraMarkers.forEach(function (marker) {
                        overlays.push(marker);
                    });
                }

                if (overlays.length > 0) {
                    map.setFitView(overlays, false, [64, 64, 64, 64], 16);
                } else {
                    map.setZoomAndCenter(config.zoom || 16, config.center || DEFAULT_CONFIG.center);
                }
            }

            function render(payload) {
                if (destroyed) {
                    return;
                }

                var data = payload || {};
                var zones = Array.isArray(data.zones) ? data.zones : [];
                var cameras = Array.isArray(data.cameras) ? data.cameras : [];
                var selectedName = data.selectedZoneName || activeZoneName || ((zones[0] || {}).name || '');

                latestZones = zones;
                activeZoneName = selectedName;

                clearZones();
                clearCameras();
                infoWindow.close();

                zones.forEach(function (zone) {
                    var toneStyle = TONE_STYLES[zone.tone] || TONE_STYLES.info;
                    var isActive = zone.name === selectedName;
                    var position = [zone.lng, zone.lat];

                    var circle = new AMap.Circle({
                        center: position,
                        radius: Number(zone.radius || 64),
                        strokeColor: toneStyle.stroke,
                        strokeWeight: isActive ? 3 : 1.5,
                        strokeOpacity: isActive ? 0.95 : 0.65,
                        strokeStyle: isActive ? 'solid' : 'dashed',
                        fillColor: toneStyle.fill,
                        fillOpacity: isActive ? toneStyle.activeFillOpacity : toneStyle.fillOpacity,
                        zIndex: isActive ? 25 : 15,
                        cursor: 'pointer'
                    });

                    var marker = new AMap.Marker({
                        position: position,
                        anchor: 'center',
                        zIndex: isActive ? 120 : 90,
                        content: createZoneBadgeHtml(zone, isActive),
                        cursor: 'pointer'
                    });

                    function handleSelect() {
                        highlightZone(zone.name, true);
                        if (typeof opts.onSelectZone === 'function') {
                            opts.onSelectZone(zone.name);
                        }
                    }

                    circle.on('click', handleSelect);
                    marker.on('click', handleSelect);

                    map.add([circle, marker]);
                    zoneEntries.push({
                        zone: zone,
                        circle: circle,
                        marker: marker
                    });
                });

                cameras.forEach(function (camera) {
                    var marker = new AMap.Marker({
                        position: [camera.lng, camera.lat],
                        anchor: 'bottom-center',
                        offset: new AMap.Pixel(0, -14),
                        zIndex: 105,
                        content: createCameraMarkerHtml(camera),
                        cursor: 'pointer',
                        visible: camerasVisible
                    });

                    marker.on('click', function () {
                        infoWindow.setContent(createCameraInfoHtml(camera));
                        infoWindow.open(map, [camera.lng, camera.lat]);
                    });

                    map.add(marker);
                    cameraMarkers.push(marker);
                });

                updateHeatLayer();
                if (data.fitView !== false) {
                    fitView();
                }
            }

            return {
                config: config,
                render: render,
                highlightZone: highlightZone,
                setMapType: function (type) {
                    if (!destroyed) {
                        layerSwitcher.setMapType(type);
                    }
                },
                setHeatLayerVisible: function (visible) {
                    heatVisible = !!visible;
                    if (heatLayer) {
                        if (heatVisible) {
                            heatLayer.show();
                        } else {
                            heatLayer.hide();
                        }
                    }
                },
                setCamerasVisible: function (visible) {
                    camerasVisible = !!visible;
                    cameraMarkers.forEach(function (marker) {
                        if (camerasVisible) {
                            marker.show();
                        } else {
                            marker.hide();
                        }
                    });
                    if (!camerasVisible) {
                        infoWindow.close();
                    }
                },
                fitView: fitView,
                resize: function () {
                    if (!destroyed && map && typeof map.resize === 'function') {
                        map.resize();
                    }
                },
                destroy: function () {
                    if (destroyed) {
                        return;
                    }
                    destroyed = true;
                    try {
                        infoWindow.close();
                        clearZones();
                        clearCameras();
                        if (heatLayer && typeof heatLayer.setMap === 'function') {
                            heatLayer.setMap(null);
                        }
                        map.destroy();
                    } catch (error) {
                        console.warn('[amap] 销毁监测地图失败:', error);
                    }
                }
            };
        });
    }

    function createTrajectoryNodeHtml(node, isFocused) {
        var classes = ['reid-map-traj-node'];
        if (node.current) {
            classes.push('is-current');
        }
        if (isFocused) {
            classes.push('is-focused');
        }

        return [
            '<div class="' + classes.join(' ') + '">',
            '  <span class="reid-map-traj-seq">' + escapeHtml(node.seq) + '</span>',
            '  <span class="reid-map-traj-tag">' + escapeHtml(node.location || node.cameraName) + '</span>',
            '</div>'
        ].join('');
    }

    function createTrajectoryInfoHtml(node) {
        return [
            '<div class="reid-map-info-card">',
            '  <div class="reid-map-info-head">',
            '    <strong>#' + escapeHtml(node.seq) + ' · ' + escapeHtml(node.cameraName || '摄像头点位') + '</strong>',
            node.current
                ? '<span class="reid-map-info-badge is-warning">当前停留</span>'
                : '<span class="reid-map-info-badge is-normal">途经点位</span>',
            '  </div>',
            '  <div class="reid-map-info-meta">',
            '    <div><span>区域位置：</span>' + escapeHtml(node.location || '未知区域') + '</div>',
            '    <div><span>景区点位：</span>' + escapeHtml(node.parkSpot || node.location || '红山公园') + '</div>',
            '    <div><span>出现时间：</span>' + escapeHtml(formatDisplayTime(node.timestamp)) + '</div>',
            '    <div><span>地理坐标：</span>' + escapeHtml(node.coordText || '') + '</div>',
            '  </div>',
            '</div>'
        ].join('');
    }

    function createTrajectoryMap(container, options) {
        var opts = options || {};
        var destroyed = false;

        return loadAMap({ baseUrl: opts.baseUrl }).then(function (loaded) {
            if (destroyed || !container) {
                return null;
            }

            var AMap = loaded.AMap;
            var config = loaded.config;
            var map = new AMap.Map(container, {
                zoom: config.zoom || 16,
                center: config.center || DEFAULT_CONFIG.center,
                viewMode: '2D',
                mapStyle: 'amap://styles/normal',
                resizeEnable: true,
                zooms: [13, 19]
            });

            addBaseControls(AMap, map);

            var layerSwitcher = createLayerSwitcher(AMap, map);
            var infoWindow = new AMap.InfoWindow({
                offset: new AMap.Pixel(0, -24),
                closeWhenClickMap: true,
                autoMove: true,
                avoid: [24, 24, 24, 24]
            });

            var polyline = null;
            var passedPolyline = null;
            var playbackMarker = null;
            var playbackRafId = null;
            var nodeEntries = [];
            var currentNodes = [];
            var focusedSeq = null;

            function stopPlayback() {
                if (playbackRafId) {
                    cancelAnimationFrame(playbackRafId);
                    playbackRafId = null;
                }
                if (playbackMarker) {
                    map.remove(playbackMarker);
                    playbackMarker = null;
                }
                if (passedPolyline) {
                    map.remove(passedPolyline);
                    passedPolyline = null;
                }
            }

            function clearOverlays() {
                stopPlayback();
                infoWindow.close();

                if (polyline) {
                    map.remove(polyline);
                    polyline = null;
                }

                nodeEntries.forEach(function (entry) {
                    map.remove(entry.marker);
                });
                nodeEntries = [];
            }

            function fitView() {
                var overlays = [];
                if (polyline) {
                    overlays.push(polyline);
                }
                nodeEntries.forEach(function (entry) {
                    overlays.push(entry.marker);
                });

                if (overlays.length > 0) {
                    map.setFitView(overlays, false, [108, 72, 64, 72], 16);
                } else {
                    map.setZoomAndCenter(config.zoom || 16, config.center || DEFAULT_CONFIG.center);
                }
            }

            function updateFocusStyles(seq) {
                focusedSeq = seq;
                nodeEntries.forEach(function (entry) {
                    var isFocused = entry.node.seq === focusedSeq;
                    entry.marker.setContent(createTrajectoryNodeHtml(entry.node, isFocused));
                    entry.marker.setzIndex(isFocused ? 140 : (entry.node.current ? 130 : 110));
                });
            }

            function focusNode(seq, openPopup) {
                var target = null;

                nodeEntries.forEach(function (entry) {
                    if (entry.node.seq === seq) {
                        target = entry;
                    }
                });

                if (!target) {
                    return;
                }

                updateFocusStyles(seq);

                if (openPopup !== false) {
                    map.panTo([target.node.lng, target.node.lat + 0.00042]);
                    infoWindow.setContent(createTrajectoryInfoHtml(target.node));
                    infoWindow.open(map, [target.node.lng, target.node.lat]);
                } else {
                    map.panTo([target.node.lng, target.node.lat]);
                }
            }

            function render(trajectoryModel, initialFocusedSeq) {
                if (destroyed) {
                    return;
                }

                var model = trajectoryModel || {};
                var nodes = Array.isArray(model.nodes) ? model.nodes : [];
                var pathLngLat = Array.isArray(model.pathLngLat)
                    ? model.pathLngLat
                    : nodes.map(function (node) { return [node.lng, node.lat]; });

                clearOverlays();
                currentNodes = nodes;
                focusedSeq = initialFocusedSeq || ((nodes[nodes.length - 1] || {}).seq || null);

                if (pathLngLat.length >= 2) {
                    polyline = new AMap.Polyline({
                        path: pathLngLat,
                        isOutline: true,
                        outlineColor: '#ffffff',
                        borderWeight: 2,
                        strokeColor: '#3f5fc8',
                        strokeWeight: 6,
                        strokeOpacity: 0.92,
                        lineJoin: 'round',
                        lineCap: 'round',
                        showDir: true,
                        zIndex: 60
                    });
                    map.add(polyline);
                }

                nodes.forEach(function (node) {
                    var isFocused = node.seq === focusedSeq;
                    var marker = new AMap.Marker({
                        position: [node.lng, node.lat],
                        anchor: 'center',
                        zIndex: isFocused ? 140 : (node.current ? 130 : 110),
                        content: createTrajectoryNodeHtml(node, isFocused),
                        cursor: 'pointer'
                    });

                    marker.on('click', function () {
                        focusNode(node.seq, true);
                        if (typeof opts.onSelectNode === 'function') {
                            opts.onSelectNode(node);
                        }
                    });

                    map.add(marker);
                    nodeEntries.push({
                        node: node,
                        marker: marker
                    });
                });

                fitView();
            }

            function playTrajectory(callbacks) {
                var cb = callbacks || {};

                if (destroyed || currentNodes.length < 2) {
                    if (typeof cb.onComplete === 'function') {
                        cb.onComplete();
                    }
                    return;
                }

                stopPlayback();
                infoWindow.close();

                var segmentDuration = 1250;
                var totalSegments = currentNodes.length - 1;
                var totalDuration = totalSegments * segmentDuration;
                var startTime = performance.now();
                var startNode = currentNodes[0];

                passedPolyline = new AMap.Polyline({
                    path: [[startNode.lng, startNode.lat]],
                    strokeColor: '#c24657',
                    strokeWeight: 6,
                    strokeOpacity: 0.96,
                    lineJoin: 'round',
                    lineCap: 'round',
                    zIndex: 85
                });

                playbackMarker = new AMap.Marker({
                    position: [startNode.lng, startNode.lat],
                    anchor: 'center',
                    zIndex: 160,
                    content: '<div class="reid-map-playback-dot"><i class="fas fa-person-walking"></i></div>'
                });

                map.add([passedPolyline, playbackMarker]);
                updateFocusStyles(startNode.seq);

                if (typeof cb.onStep === 'function') {
                    cb.onStep(startNode);
                }

                var lastReportedSeq = startNode.seq;

                function tick(now) {
                    if (destroyed || !playbackMarker) {
                        return;
                    }

                    var elapsed = now - startTime;
                    var progress = Math.min(1, elapsed / totalDuration);
                    var scaled = progress * totalSegments;
                    var segIndex = Math.min(totalSegments - 1, Math.floor(scaled));
                    var segProgress = scaled - segIndex;
                    var fromNode = currentNodes[segIndex];
                    var toNode = currentNodes[segIndex + 1];
                    var currentLng = fromNode.lng + (toNode.lng - fromNode.lng) * segProgress;
                    var currentLat = fromNode.lat + (toNode.lat - fromNode.lat) * segProgress;

                    var tracePath = [];
                    var idx;
                    for (idx = 0; idx <= segIndex; idx += 1) {
                        tracePath.push([currentNodes[idx].lng, currentNodes[idx].lat]);
                    }
                    tracePath.push([currentLng, currentLat]);

                    passedPolyline.setPath(tracePath);
                    playbackMarker.setPosition([currentLng, currentLat]);

                    var activeNode = segProgress >= 0.85 ? toNode : fromNode;
                    if (activeNode.seq !== lastReportedSeq) {
                        lastReportedSeq = activeNode.seq;
                        updateFocusStyles(activeNode.seq);
                        if (typeof cb.onStep === 'function') {
                            cb.onStep(activeNode);
                        }
                    }

                    if (progress < 1) {
                        playbackRafId = requestAnimationFrame(tick);
                    } else {
                        var endNode = currentNodes[currentNodes.length - 1];
                        playbackRafId = null;
                        if (playbackMarker) {
                            map.remove(playbackMarker);
                            playbackMarker = null;
                        }
                        focusNode(endNode.seq, true);
                        if (typeof cb.onStep === 'function') {
                            cb.onStep(endNode);
                        }
                        if (typeof cb.onComplete === 'function') {
                            cb.onComplete();
                        }
                    }
                }

                playbackRafId = requestAnimationFrame(tick);
            }

            return {
                config: config,
                render: render,
                focusNode: focusNode,
                playTrajectory: playTrajectory,
                stopPlayback: stopPlayback,
                setMapType: function (type) {
                    if (!destroyed) {
                        layerSwitcher.setMapType(type);
                    }
                },
                fitView: fitView,
                resize: function () {
                    if (!destroyed && map && typeof map.resize === 'function') {
                        map.resize();
                    }
                },
                destroy: function () {
                    if (destroyed) {
                        return;
                    }
                    destroyed = true;
                    try {
                        clearOverlays();
                        map.destroy();
                    } catch (error) {
                        console.warn('[amap] 销毁轨迹地图失败:', error);
                    }
                }
            };
        });
    }

    window.REID_AMAP_SERVICE = {
        DEFAULT_CONFIG: Object.assign({}, DEFAULT_CONFIG),
        clearLocalConfig: clearLocalConfig,
        createMonitoringMap: createMonitoringMap,
        createTrajectoryMap: createTrajectoryMap,
        getLocalConfig: getLocalConfig,
        loadAMap: loadAMap,
        resolveConfig: resolveConfig,
        saveLocalConfig: saveLocalConfig
    };
}());
