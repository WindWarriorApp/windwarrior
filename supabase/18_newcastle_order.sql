-- 2 Jan 2027 (Kev): Newcastle coast order – Red Head, Blacksmiths, Croudace, Valentine, 16 Footers, Toowoon (Central Coast), Muddies (Old Bar)
update public.spots s set sort = v.sort from (values
  ('Red Head', 11), ('Blacksmiths', 12), ('Croudace Bay', 13), ('Valentine', 14),
  ('16 Footers', 15), ('Toowoon Bay', 16), ('Muddies', 17)) v(name, sort)
where s.name = v.name;
select name, sort from public.spots where region = 'Newcastle' order by sort;
