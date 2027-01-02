from pathlib import Path
from collections import defaultdict, Counter, deque
from decimal import Decimal, ROUND_HALF_UP
import argparse, gzip, hashlib, json, re
from urllib.parse import urlsplit
import pyarrow.parquet as pq

parser=argparse.ArgumentParser(description='Reproduce the licensed Safeway catalog snapshot from the pinned public archives')
parser.add_argument('--prices', type=Path, required=True)
parser.add_argument('--image-index', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True)
args=parser.parse_args()
OUT=args.out
if OUT.exists() and any(OUT.iterdir()): raise ValueError('Output must be empty')
OUT.mkdir(parents=True,exist_ok=True)
RATE=Decimal('25959.0')
GROUPS=[
 ('frozen','Thực phẩm đông lạnh',{'en:frozen-foods'}),
 ('drinks','Đồ uống',{'en:beverages','en:beverages-and-beverages-preparations'}),
 ('dairy','Sữa và chế phẩm',{'en:dairies'}),
 ('meat','Thịt và chế phẩm',{'en:meats-and-their-products','en:meats'}),
 ('snack','Bánh kẹo và đồ ăn vặt',{'en:snacks','en:confectioneries','en:biscuits-and-cakes'}),
 ('pantry','Gia vị và nước sốt',{'en:condiments','en:sauces','en:cooking-helpers'}),
 ('grain','Ngũ cốc và mì',{'en:cereals-and-potatoes','en:cereals-and-their-products','en:pastas','en:breads'}),
 ('canned','Đồ hộp',{'en:canned-foods'}),
 ('meal','Thực phẩm chế biến',{'en:meals','en:prepared-meals','en:soups'}),
 ('produce','Rau củ quả',{'en:fruits-and-vegetables-based-foods'}),
 ('dessert','Tráng miệng',{'en:desserts'}),
]
cols=['product_code','product_image_url','product_product_name','currency','price','location_osm_brand','location_osm_address_country_code','price_per','date','product_categories_tags','product_quantity','product_brands','id','type','duplicate_of','price_is_discounted']
f=pq.read_table(args.prices,columns=cols).to_pandas()
f=f[(f.currency=='USD')&(f.location_osm_brand=='Safeway')&(f.location_osm_address_country_code=='US')&(f.price_per.isna()|(f.price_per=='UNIT'))&f.product_image_url.str.startswith('https://images.openfoodfacts.org/images/products/',na=False)&f.product_code.notna()&f.product_product_name.notna()&f.price.notna()&(f.type=='PRODUCT')&f.duplicate_of.isna()]
f=f.sort_values(['date','id'],ascending=False).drop_duplicates('product_code')
rows={}
for r in f.itertuples():
 code=str(r.product_code)
 if not re.fullmatch(r'\d{13}',code) or not r.price or r.price<=0 or r.price>500: continue
 name=' '.join(str(r.product_product_name).split())
 if len(name)<3 or len(name)>200 or name.lower() in ('unknown','product','food','undefined','test','n/a'):continue
 img=urlsplit(r.product_image_url)
 prefix='data/'+img.path.removeprefix('/images/products/').rsplit('/',1)[0]+'/'
 if prefix!='data/'+code[:3]+'/'+code[3:6]+'/'+code[6:9]+'/'+code[9:]+'/':continue
 if not re.fullmatch(r'front_[a-z]{2}\.\d+\.400\.jpg',img.path.rsplit('/',1)[-1]):continue
 tags=set(r.product_categories_tags if r.product_categories_tags is not None else [])
 group=next(((key,label) for key,label,values in GROUPS if tags&values),None)
 if group is None:continue
 brand=' '.join(str(r.product_brands or '').split()) if isinstance(r.product_brands,str) else ''
 quantity=' '.join(str(r.product_quantity or '').split()) if isinstance(r.product_quantity,str) else ''
 display=name if not brand or brand.casefold() in name.casefold() else (brand+' - '+name)
 if len(display)>255:display=name
 price=Decimal(str(r.price))
 rows[prefix]={'code':code,'name':display,'brand':brand,'quantity':quantity[:50],'category':group[1],'category_slug':'off-'+group[0],'price_usd':format(price,'f'),'reference_price_vnd':int((price*RATE).quantize(Decimal('1'),rounding=ROUND_HALF_UP)),'observed_on':str(r.date),'price_id':int(r.id),'is_discounted':bool(r.price_is_discounted),'front_url':r.product_image_url}
print('Eligible categorized product records:',len(rows),flush=True)
matches=defaultdict(list)
with gzip.open(args.image_index,'rt',encoding='utf8') as inp:
 for line in inp:
  if not line.endswith('.400.jpg\n'): continue
  key=line.strip(); prefix, name=key.rsplit('/',1); prefix+='/'
  if prefix not in rows or not re.fullmatch(r'\d+\.400\.jpg',name):continue
  matches[prefix].append(key)
groups=defaultdict(deque)
for prefix,row in rows.items():
 # Two distinct original contributor image IDs in published AWS index; front crop from price dataset.
 # Keep raw shot IDs separate; some shots may be of ingredient/nutrition labels.
 keys=sorted(set(matches[prefix]),key=lambda k:int(k.rsplit('/',1)[1].split('.')[0]))
 if len(keys)<2:continue
 row['images']=[row.pop('front_url')]+['https://openfoodfacts-images.s3.eu-west-3.amazonaws.com/'+k for k in keys[:2]]
 groups[row['category_slug']].append(row)
print('eligible with >=2 raw photos:',sum(map(len,groups.values())),Counter({k:len(v) for k,v in groups.items()}),flush=True)
# Round robin across actual source category groups; most recent price per barcode.
selected=[]
while len(selected)<2000 and any(groups.values()):
 for key in sorted(groups):
  if groups[key] and len(selected)<2000:selected.append(groups[key].popleft())
assert len(selected)==2000 and len({r['code'] for r in selected})==2000
for i in range(0,len(selected),100):
 (OUT/f'part-{i//100+1:02d}.json').write_text(json.dumps(selected[i:i+100],ensure_ascii=False,separators=(',',':'))+'\n')
meta={'dataset':'Open Prices + Open Food Facts','data_license':'ODbL-1.0','image_license':'CC-BY-SA-4.0','price_dataset_url':'https://huggingface.co/datasets/openfoodfacts/open-prices','price_snapshot_sha256':hashlib.file_digest((args.prices).open('rb'),'sha256').hexdigest(),'image_index_url':'https://openfoodfacts-images.s3.eu-west-3.amazonaws.com/data/data_keys.gz','image_index_sha256':hashlib.file_digest((args.image_index).open('rb'),'sha256').hexdigest(),'retrieved_on':'2027-01-02','retailer_observed':'Safeway','country':'US','original_currency':'USD','rate_vnd_per_usd':str(RATE),'fx_record_date':'2026-09-30','fx_source':'https://fiscaldata.treasury.gov/datasets/treasury-reporting-rates-exchange/','count':len(selected),'images':sum(len(r['images']) for r in selected),'category_counts':dict(Counter(r['category'] for r in selected))}
(OUT/'metadata.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(meta,ensure_ascii=False,indent=2),flush=True)
