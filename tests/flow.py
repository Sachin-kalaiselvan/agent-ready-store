FIX = [
 ["easy for AI shopping agents to understand", {"title":"Indigo Loom handloom cotton kurta, indigo, straight fit","desc":"Straight-fit kurta in handloom cotton, hand block printed in indigo. Three-quarter sleeves, side slits, knee length. Machine wash cold, dry in shade.","attrs":[{"k":"fabric","v":"handloom cotton"},{"k":"sleeve","v":"three-quarter"},{"k":"length","v":"knee"},{"k":"print","v":"hand block"}],"category":"Women > Kurtas","missing":["size chart"]}],
 ["Make this product listing easy", {"desc":"Food-grade stainless steel bottle, 1 litre, single wall, leak-proof steel cap. Dishwasher safe. Not insulated.","attrs":[{"k":"material","v":"stainless steel 304"},{"k":"capacity","v":"1 litre"},{"k":"insulated","v":"no"},{"k":"cap","v":"steel screw"}]}],
 ["AI shopping agent", {"__tools":[{"name":"search_catalog","input":{"query":"cotton kurta","max_price":1500}},{"name":"search_catalog","input":{"query":"silk saree"}}],"__text":"I found the Indigo Loom handloom cotton kurta at ₹1,299, delivered in 4 days with a 7-day return window. Want me to order it?"}],
]
async def go(pg, r):
    await pg.click(f"#nav a[data-go={r}]"); await pg.wait_for_timeout(500)
async def run(pg, tag, shot):
    await shot("empty")
    await pg.click("#imp2"); await pg.wait_for_timeout(300)
    await pg.fill(".modal textarea", "title,price,mrp,stock,sku,category,description,fabric\nIndigo cotton kurta,1299,1899,14,IL-K-01,Women > Kurtas,Kurta,cotton\nSteel bottle 1L,349,499,40,IL-B-01,Home > Bottles,,\nMasala chai tin,450,450,0,IL-T-01,Food > Tea,Assam CTC with spices,")
    await pg.click(".modal [data-a='1']"); await pg.wait_for_timeout(700)
    await shot("catalog")
    await pg.click("[data-cv=agent]"); await pg.wait_for_timeout(400); await shot("catalog-agent"); await pg.click("[data-cv=shop]")
    await pg.click(".pc >> nth=2"); await pg.wait_for_timeout(400)
    await pg.click("#fix"); await pg.wait_for_timeout(900)
    await pg.fill("[data-f=gtin]", "8901234567890"); await pg.press("[data-f=gtin]", "Tab"); await pg.wait_for_timeout(300)
    await shot("product")
    await pg.click("#psave"); await pg.wait_for_timeout(400)
    await go(pg, "quality"); await shot("quality")
    await pg.click("#fixall"); await pg.wait_for_timeout(1500)
    await go(pg, "store"); await pg.fill("#s_name","Indigo Loom"); await pg.fill("#s_domain","https://indigoloom.in"); await pg.fill("#s_returns","7-day returns on unused items with tags, refund in 5 days"); await pg.fill("#s_shipping","Free shipping over 999, ships next day via Delhivery"); await pg.fill("#s_support","help@indigoloom.in"); await pg.click("#ssave"); await pg.wait_for_timeout(300)
    await shot("store")
    await go(pg, "agent")
    await pg.click("[data-ex] >> nth=0"); await pg.wait_for_timeout(1500); await shot("agent")
    await go(pg, "audit"); await pg.fill("#nq", "cotton kurta under 1500"); await pg.click("#addq"); await pg.wait_for_timeout(300); await pg.fill("#nq", "silk saree"); await pg.click("#addq"); await pg.wait_for_timeout(1400); await shot("audit")
    await go(pg, "sessions"); await shot("sessions"); await pg.click("[data-sess] >> nth=0"); await pg.wait_for_timeout(400); await shot("session")
    await go(pg, "feeds"); await shot("feeds"); await pg.click("[data-feed=llms]"); await pg.wait_for_timeout(300)
    await go(pg, "orders"); await shot("orders")
    await go(pg, "analytics"); await pg.wait_for_timeout(800); await shot("analytics")
    await go(pg, "overview"); await pg.wait_for_timeout(1400); await shot("overview")
