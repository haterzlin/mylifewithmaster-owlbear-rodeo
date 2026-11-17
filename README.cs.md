# Můj život s Pánem

[English](README.md) · Česká verze

Veřejná beta verze rozšíření pro [Owlbear Rodeo](https://www.owlbear.rodeo/) ke správě hry **My Life with Master**.

## Spuštění

Vyžaduje Node.js a npm.

```bash
npm install
npm run dev -- --host 127.0.0.1
```

V Owlbear Rodeo přidej rozšíření pomocí manifestu:

```text
http://localhost:5173/manifest.json
```

Produkční manifest:

```text
https://lubomir.mlich.cz/lifewithmymaster/dist/manifest.json
```

Pro ověření produkčního sestavení:

```bash
npm run build
```

Testy:

```bash
npm test
```

Automatické testy ověřují normalizaci dat, oprávnění hráčů a Vypravěče,
sdílené známosti s individuální hodnotou Lásky, hody k4 a následky akcí na
statistiky služebníků, výpomoc, Projevy hrůzy, Finále, remízy a odstranění
známostí. Aktuálně je k dispozici 18 testů. UI a integrační testy Owlbear SDK
zatím nejsou součástí projektu.

## Funkce

- společný popis Pána, sídla a prostředí;
- služebníci s atributy Sebenenávist, Únava, Více než lidský a Méně než lidský;
- všechny známosti viditelné pro všechny služebníky s individuální hodnotou Lásky;
- přejmenování a odstranění známosti Vypravěčem včetně jejích vazeb;
- oprávnění Vypravěče a hráčů;
- samostatná sekce Známosti v panelu služebníka;
- herní akce s hody k4: Vzdorovat příkazu pána, Násilí, Zlotřilost a Sbližování;
- bonusové kostky Intimita k4, Zoufalství k6 a Upřímnost k8;
- vzájemná výpomoc, zajetí a vymanění, Projevy hrůzy a Finále;
- samostatný panel Finále s více pomocníky a oddělenými bonusy obou stran;
- automatické změny Lásky, Sebenenávisti a Únavy po hodech;
- Záznam hry synchronizovaný mezi hráči s posledními 10 položkami;
- synchronizace dat v rámci místnosti Owlbear Rodeo.
- přebírání světlého/tmavého motivu Owlbear Rodeo včetně jeho změn za běhu.
- přepínání mezi českou a anglickou verzí; volba jazyka se uloží v prohlížeči.

Záznam hry se ukládá do metadat místnosti, takže se posledních 10 položek
zobrazí i hráčům, kteří se připojí později. Nové položky se současně posílají
aktuálně připojeným hráčům pomocí broadcast zpráv Owlbear Rodeo.

## Stav vývoje

Projekt je ve veřejné beta verzi. Data se ukládají do metadat aktuální
místnosti Owlbear Rodeo. Rozšíření je dostupné na produkční adrese manifestu,
ale zatím není zařazené v oficiálním katalogu rozšíření Owlbear Rodeo.

Projekt je distribuován pod licencí [MIT](LICENSE).
