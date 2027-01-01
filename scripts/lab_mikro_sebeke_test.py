"""Laboratuvar GES + batarya aracı için Julia'sız sınama: hazirla (ağsız) → sahte REopt sonucu → sonuc.

REopt.jl bu sınamada ÇALIŞMAZ; basit bir kural tabanlı dağıtımla REopt'un sonuç anahtarları taklit edilir.
Amaç Python tarafının (girdi biçimi, sonuç okuma, sayfa dosyası) bozulmadığını görmektir; sayılar anlamsızdır.
Kullanım: python3 scripts/lab_mikro_sebeke_test.py <REopt.jl deposu>/data   (sonra: node scripts/lab_mikro_sebeke_sayfa_test.js data/lab/mikro_sebeke.json)
"""
import json
import os
import subprocess
import sys

KOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
ARA = "/tmp/mikro_sebeke_test"
os.environ["MIKRO_SEBEKE_ARA"] = ARA
BETIK = os.path.join(KOK, "collector", "lab_mikro_sebeke.py")


def sahte(d, pv_kw, es_kwh, es_kw, bau):
    yuk = d["ElectricLoad"]["loads_kw"]
    pf = d["PV"]["production_factor_series"]
    soc, kap = 0.5 * es_kwh, es_kwh
    s = {k: [] for k in ("yuke", "sebeke", "bat", "bat_yuke", "al", "soc")}
    for L, f in zip(yuk, pf):
        p = pv_kw * f
        yuke = min(p, L)
        fazla = p - yuke
        sarj = min(fazla, es_kw, (kap - soc) / 0.9) if kap else 0.0
        soc += sarj * 0.9
        eksik = L - yuke
        desarj = min(eksik, es_kw, soc * 0.95) if kap else 0.0
        soc -= desarj / 0.95
        s["yuke"].append(yuke); s["bat"].append(sarj); s["sebeke"].append(fazla - sarj)
        s["bat_yuke"].append(desarj); s["al"].append(eksik - desarj); s["soc"].append(soc / kap if kap else 0.0)
    fiyat, satis = d["ElectricTariff"]["blended_annual_energy_rate"], d["ElectricTariff"]["wholesale_rate"]
    fatura, fatura_b = sum(s["al"]) * fiyat, sum(yuk) * fiyat
    yat = pv_kw * d["PV"]["installed_cost_per_kw"] + es_kwh * 300 + es_kw * 200
    r = {"status": "optimal",
         "ElectricLoad": {"load_series_kw": yuk},
         "PV": {"size_kw": pv_kw, "year_one_energy_produced_kwh": pv_kw * sum(pf),
                "electric_to_load_series_kw": s["yuke"], "electric_to_grid_series_kw": s["sebeke"],
                "electric_to_storage_series_kw": s["bat"]},
         "ElectricStorage": {"size_kwh": es_kwh, "size_kw": es_kw, "storage_to_load_series_kw": s["bat_yuke"],
                             "soc_series_fraction": s["soc"]},
         "ElectricUtility": {"annual_energy_supplied_kwh": sum(s["al"]), "electric_to_load_series_kw": s["al"],
                             "annual_emissions_tonnes_CO2": sum(s["al"]) * 0.479 / 1000},
         "ElectricTariff": {"year_one_bill_before_tax": fatura, "year_one_export_benefit_before_tax": -sum(s["sebeke"]) * satis},
         "Financial": {"lcc": yat + 13 * (fatura - sum(s["sebeke"]) * satis), "initial_capital_costs": yat}}
    if bau:
        r["Financial"]["lcc_bau"] = 13 * fatura_b
        r["Financial"]["npv"] = r["Financial"]["lcc_bau"] - r["Financial"]["lcc"]
        r["Financial"]["simple_payback_years"] = yat / max(1.0, fatura_b - fatura + sum(s["sebeke"]) * satis)
        r["ElectricUtility"]["annual_energy_supplied_kwh_bau"] = sum(yuk)
        r["ElectricUtility"]["annual_emissions_tonnes_CO2_bau"] = sum(yuk) * 0.479 / 1000
        r["ElectricTariff"]["year_one_bill_before_tax_bau"] = fatura_b
    return r


def main():
    veri = sys.argv[1]
    subprocess.run([sys.executable, BETIK, "hazirla", "--reopt-veri", veri, "--isinim-sentetik"], check=True)
    boy = {"planlanan": (835, 200, 100), "optimum": (700, 0, 0), "dayaniklilik": (700, 450, 80)}
    meta = json.load(open(os.path.join(ARA, "meta.json")))
    for s in meta["senaryolar"]:
        d = json.load(open(os.path.join(ARA, f"senaryo_{s['ad']}.json")))
        assert len(d["ElectricLoad"]["loads_kw"]) == 8760 and len(d["PV"]["production_factor_series"]) == 8760
        assert d["PV"]["federal_itc_fraction"] == 0 and d["Financial"]["offtaker_tax_rate_fraction"] == 0
        if s["ad"] == "planlanan":
            assert d["ElectricStorage"]["min_kwh"] == d["ElectricStorage"]["max_kwh"] == 200
        if s["ad"] == "dayaniklilik":
            u = d["ElectricUtility"]
            assert u["outage_end_time_step"] - u["outage_start_time_step"] == 7
        json.dump(sahte(d, *boy[s["ad"]], s["bau"]), open(os.path.join(ARA, f"sonuc_{s['ad']}.json"), "w"))
    subprocess.run([sys.executable, BETIK, "sonuc"], check=True)
    o = json.load(open(os.path.join(KOK, "data", "lab", "mikro_sebeke.json")))
    assert [s["ad"] for s in o["senaryolar"]] == ["planlanan", "optimum", "dayaniklilik"], o["hatalar"]
    p = o["senaryolar"][0]
    assert len(p["tipik_gun"]["temmuz"]["yuk"]) == 24 and len(p["aylik"]) == 12
    assert o["senaryolar"][2]["nbd_usd"] is not None and o["senaryolar"][2]["kesinti"]["sure_saat"] == 8
    print("TAMAM")


if __name__ == "__main__":
    main()
