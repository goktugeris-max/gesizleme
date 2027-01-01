# Laboratuvar: GES + batarya boyutlandırma — REopt.jl çözümü (collector/lab_mikro_sebeke.py hazirla → bu betik → ... sonuc).
# Girdi: <klasör>/meta.json ve senaryo_<ad>.json; çıktı: <klasör>/sonuc_<ad>.json (REopt sonuç sözlüğü).
# "bau" = true olan senaryo, karşılaştırma için mevcut durumla (yalnız şebeke) birlikte çözülür ve NBD/geri ödeme verir.
# Kullanım: julia --project=<ortam> collector/lab_mikro_sebeke.jl [/tmp/mikro_sebeke]
using REopt, JuMP, HiGHS, JSON

dizin = length(ARGS) > 0 ? ARGS[1] : get(ENV, "MIKRO_SEBEKE_ARA", "/tmp/mikro_sebeke")
meta = JSON.parsefile(joinpath(dizin, "meta.json"))

model() = Model(optimizer_with_attributes(HiGHS.Optimizer,
    "output_flag" => false, "mip_rel_gap" => 0.01, "time_limit" => 1200.0))

for s in meta["senaryolar"]
    ad = s["ad"]
    d = JSON.parsefile(joinpath(dizin, "senaryo_$(ad).json"))
    t0 = time()
    r = try
        s["bau"] ? run_reopt([model(), model()], d) : run_reopt(model(), d)
    catch e
        Dict("status" => "error", "Messages" => Dict("errors" => [sprint(showerror, e)]))
    end
    r isa Dict || (r = Dict("status" => "error", "Messages" => Dict("errors" => ["çözüm sözlüğü dönmedi"])))
    open(joinpath(dizin, "sonuc_$(ad).json"), "w") do f
        JSON.print(f, r)
    end
    pv = get(get(r, "PV", Dict()), "size_kw", nothing)
    es = get(get(r, "ElectricStorage", Dict()), "size_kwh", nothing)
    println("$(ad): durum $(get(r, "status", "?")), GES $(pv) kW, batarya $(es) kWh, $(round(time() - t0, digits=0)) sn")
    if get(r, "status", "") == "error"
        println("  ", first(string(get(r, "Messages", "")), 800))
    end
end
