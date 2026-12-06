const EcoMapModule = {
    map: null,
    markers: [], 
    reports: [],

    // Nguồn ô bản đồ: OpenStreetMap là chính, OSM.de / OSM France dự phòng (dữ liệu OSM luôn mới); Esri chỉ là phương án cuối vì ranh giới hành chính cũ khi OSM bị chặn/lỗi (hay gặp trên di động)
    tileSources: [
        { url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', opts: { maxZoom: 19, attribution: '© OpenStreetMap' } },
        { url: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png', opts: { maxZoom: 18, attribution: '© OpenStreetMap' } },
        { url: 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', opts: { maxZoom: 19, attribution: '© OpenStreetMap France' } },
        { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', opts: { maxZoom: 19, attribution: 'Tiles © Esri' } }
    ],
    tileIndex: 0,
    tileErrors: 0,
    tileLayer: null,

    // Màn hình bản đồ hiện dần (opacity) nên Leaflet có thể đo sai kích thước lúc khởi tạo -> đo lại nhiều lần
    refreshSize() {
        if (!this.map) return;
        const fix = () => { if (this.map) this.map.invalidateSize(); };
        requestAnimationFrame(fix);
        [150, 400, 900].forEach(ms => setTimeout(fix, ms));
    },

    useTileSource(i) {
        const src = this.tileSources[i];
        if (!src) return;
        if (this.tileLayer) this.map.removeLayer(this.tileLayer);
        this.tileIndex = i;
        this.tileErrors = 0;
        this.tileLayer = L.tileLayer(src.url, src.opts).addTo(this.map);
        this.tileLayer.on('tileerror', () => {
            this.tileErrors++;
            if (this.tileErrors >= 3 && this.tileIndex < this.tileSources.length - 1) {
                this.useTileSource(this.tileIndex + 1);
            }
        });
    },

    // Ranh giới 34 tỉnh/thành (sau sáp nhập 1/7/2025) vẽ đè lên nền bản đồ.
    // Dữ liệu: nguyenduy1133/Free-GIS-Data, đã làm gọn (~230 KB) trong data/vn-provinces-34.json
    loadProvinces() {
        if (!this.map) return;
        if (!this.map.getPane('provinces')) {
            const pane = this.map.createPane('provinces');
            pane.style.zIndex = 350;
        }
        fetch('data/vn-provinces-34.json')
            .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
            .then(geo => {
                if (!this.map) return;
                this.provinceLayer = L.geoJSON(geo, {
                    pane: 'provinces',
                    style: { color: '#1E9F4A', weight: 2, opacity: 0.9, fillColor: '#27C860', fillOpacity: 0.06 },
                    onEachFeature: (feature, layer) => {
                        const p = feature.properties || {};
                        const extra = p.merged && p.merged !== p.name ? `<br><small>Gồm: ${p.merged}</small>` : '';
                        layer.bindTooltip(`<b>${p.name}</b>${extra}`, { sticky: true });
                    }
                }).addTo(this.map);
                if (this.map.attributionControl) {
                    this.map.attributionControl.addAttribution('Ranh giới 34 tỉnh: Free-GIS-Data');
                }
            })
            .catch(err => console.log('Không tải được ranh giới 34 tỉnh:', err));
    },

    init() {
        if (this.map) { this.refreshSize(); return; }

        const container = document.getElementById('eco-map-container');
        if (!container) return;
        if (typeof L === 'undefined') {
            container.innerHTML = '<p style="padding:90px 24px;text-align:center;color:#666;">Không tải được bản đồ. Vui lòng kiểm tra kết nối mạng rồi thử lại.</p>';
            return;
        }

        // Nút zoom đặt góc dưới phải để không bị nút "quay lại" che mất
        this.map = L.map(container, { zoomControl: false }).setView([14.0583, 108.2772], 6);
        L.control.zoom({ position: 'bottomright' }).addTo(this.map);

        this.useTileSource(0);
        this.loadProvinces();
        this.loadReports();
        this.refreshSize();

        if (window.ResizeObserver) {
            new ResizeObserver(() => { if (this.map) this.map.invalidateSize(); }).observe(container);
        }
        window.addEventListener('resize', () => this.refreshSize());
        window.addEventListener('orientationchange', () => this.refreshSize());

        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition((position) => {
                const lat = position.coords.latitude;
                const lng = position.coords.longitude;
                this.map.invalidateSize();
                this.map.setView([lat, lng], 15);

                L.marker([lat, lng]).addTo(this.map)
                    .bindPopup("<b>Vị trí của bạn</b>").openPopup();

                window.currentLocation = {lat, lng};
            }, () => {
                console.log("Giới hạn vị trí.");
            }, { timeout: 10000, maximumAge: 60000 });
        }
    },

    loadReports() {
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem("eco_map_reports")); } catch (e) { saved = null; }
        if (Array.isArray(saved)) {
            this.reports = saved;
        } else {
            // Mẫu demo giả lập 1 số điểm
            this.reports = [
                { id: "1", lat: 10.762622, lng: 106.660172, type: 'pollution', desc: 'Bãi rác tự phát', timestamp: Date.now() - 100000 },
                { id: "2", lat: 21.028511, lng: 105.804817, type: 'cleaned', desc: 'Vừa dọn dẹp', timestamp: Date.now() - 200000 }
            ];
            this.saveReports();
        }
        this.renderMarkers();
    },

    saveReports() {
        localStorage.setItem("eco_map_reports", JSON.stringify(this.reports));
    },

    createRedIcon() {
        return new L.Icon({
          iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
          shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
          iconSize: [25, 41],
          iconAnchor: [12, 41],
          popupAnchor: [1, -34],
          shadowSize: [41, 41]
        });
    },

    createGreenIcon() {
        return new L.Icon({
          iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png',
          shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
          iconSize: [25, 41],
          iconAnchor: [12, 41],
          popupAnchor: [1, -34],
          shadowSize: [41, 41]
        });
    },

    renderMarkers() {
        this.markers.forEach(m => this.map.removeLayer(m));
        this.markers = [];

        this.reports.forEach(report => {
            const icon = report.type === 'pollution' ? this.createRedIcon() : this.createGreenIcon();
            const marker = L.marker([report.lat, report.lng], { icon }).addTo(this.map);
            
            const popupContent = document.createElement('div');
            if (report.type === 'pollution') {
                let imgHtml = report.imgBase64 ? `<img src="${report.imgBase64}" style="width: 100%; height: 100px; object-fit: cover; border-radius: 8px; margin-bottom: 8px;">` : '';
                popupContent.innerHTML = `
                    <div style="text-align:center; min-width: 140px;">
                        ${imgHtml}
                        <h3 style="margin-bottom:4px;font-size:15px;color:var(--danger)">Điểm đen ô nhiễm</h3>
                        <p style="margin-bottom:10px;font-size:12px;color:var(--text-main)">${report.desc || 'Cần dọn dẹp'}</p>
                        <button class="action-btn btn-primary" style="width: 100%; padding: 6px 12px; font-size:12px; border-radius: 6px; border:none; color:white; background:var(--primary-gradient);" onclick="EcoMapModule.markCleaned('${report.id}')">
                            <i class="fa-solid fa-broom"></i> Đã Dọn Xong
                        </button>
                    </div>
                `;
            } else {
                let imgHtml = report.imgBase64 ? `<img src="${report.imgBase64}" style="width: 100%; height: 100px; object-fit: cover; border-radius: 8px; margin-bottom: 8px; opacity: 0.8; filter: grayscale(50%);">` : '';
                popupContent.innerHTML = `
                    <div style="text-align:center; min-width: 140px;">
                        ${imgHtml}
                        <h3 style="margin-bottom:4px;font-size:15px;color:var(--primary)">Đã xử lý</h3>
                        <p style="margin-bottom:0;font-size:12px;color:var(--text-muted)">Đã được dọn dẹp bởi người dùng.</p>
                    </div>
                `;
            }
            
            marker.bindPopup(popupContent);
            this.markers.push(marker);
        });
    },

    addReport(lat, lng, desc, imgBase64) {
        if (!this.map) this.init();
        if (!this.map) return;
        const newReport = {
            id: Date.now().toString(),
            lat,
            lng,
            desc,
            imgBase64: imgBase64 || null,
            type: 'pollution',
            timestamp: Date.now()
        };
        this.reports.push(newReport);
        this.saveReports();
        this.renderMarkers();
        this.map.setView([lat, lng], 16);
    },

    markCleaned(id) {
        const rep = this.reports.find(r => r.id === id);
        if (rep) {
            rep.type = 'cleaned';
            this.saveReports();
            this.renderMarkers();
            
            alert("Tuyệt vời! Cảm ơn hành động dọn dẹp bảo vệ môi trường của bạn.");
        }
    }
};

window.EcoMapModule = EcoMapModule;

// Tương tác giao diện báo cáo
document.addEventListener('DOMContentLoaded', () => {
    const pinToMapBtn = document.getElementById('pin-to-map-btn');
    
    if (pinToMapBtn) {
        pinToMapBtn.addEventListener('click', () => {
            if (!window.currentLocation) {
                // Thêm tọa độ mock nếu chưa có GPS
                window.currentLocation = {lat: 10.762622, lng: 106.660172}; 
            }
            if (!window.currentMapReportImage) {
                alert("Ảnh nội dung bị lỗi hoặc không tồn tại.");
                return;
            }

            EcoMapModule.addReport(
                window.currentLocation.lat, 
                window.currentLocation.lng, 
                window.currentMapReportDesc || "Vật thể", 
                window.currentMapReportImage
            );
            
            const sheet = document.getElementById('result-sheet');
            if (sheet) {
                sheet.classList.remove('sheet-open');
                setTimeout(() => sheet.classList.add('hidden'), 400);
            }
            
            alert("Ghi nhận bản đồ thành công!");
            if(window.navigateTo) window.navigateTo('map-screen');
        });
    }
});
