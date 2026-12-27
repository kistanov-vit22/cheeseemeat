import json
import logging
import secrets

from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from .models import Order
from .orders import OrderError, create_order

log = logging.getLogger(__name__)
FAILED = 'Не удалось оформить заказ, попробуйте ещё раз'


@csrf_exempt  # заказ оформляют без входа: сессия покупателя здесь не используется
@never_cache
def api(request):
    """Тот же формат, что у прежнего скрипта Google Таблицы, поэтому checkout.js работает с обоими."""
    if request.method == 'POST':
        return new_order(request)
    if request.GET.get('action') == 'status':
        number, token = request.GET.get('id', ''), request.GET.get('token', '')
        order = Order.objects.filter(number=number).first() if number.isdecimal() and len(number) < 10 else None
        if order and secrets.compare_digest(order.token.encode(), token.encode()):
            return JsonResponse({'status': order.get_status_display()})
        return JsonResponse({'error': 'not_found'})
    return JsonResponse({'ok': True})


def new_order(request):
    try:
        data = json.loads(request.body)
        if not isinstance(data, dict) or data.get('action') != 'order':
            raise ValueError
    except ValueError:
        return JsonResponse({'error': FAILED}, status=400)
    try:
        order = create_order(data)
    except OrderError as e:
        return JsonResponse({'error': str(e)})
    except Exception:
        log.exception('Заказ не записан')
        return JsonResponse({'error': FAILED}, status=500)
    return JsonResponse({'ok': True, 'order': {'id': str(order.number), 'token': order.token, 'total': order.total, 'delivery': order.delivery}})
