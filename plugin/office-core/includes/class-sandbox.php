<?php
/**
 * Изолированная выдача HTML-страниц пользовательских вкладок (/office-sandbox/{project_id}/{page_key}/).
 *
 * Отдельный маршрут со своим HTTP-заголовком CSP и директивой sandbox (без allow-same-origin),
 * чтобы не ослаблять CSP основного офиса и не давать встроенному коду доступ к cookie, nonce и DOM.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Песочница для вкладок типа «Из кода страницы».
 */
final class Sandbox {

	/**
	 * Белый список популярных CDN, разрешённых внутри песочницы.
	 */
	public const CDN_SCRIPTS = array(
		'https://cdn.jsdelivr.net',
		'https://unpkg.com',
		'https://cdnjs.cloudflare.com',
		'https://cdn.tailwindcss.com',
		'https://esm.sh',
		'https://ga.jspm.io',
		'https://code.jquery.com',
		'https://ajax.googleapis.com',
		'https://www.gstatic.com',
	);

	public const CDN_STYLES = array(
		'https://fonts.googleapis.com',
		'https://cdn.jsdelivr.net',
		'https://unpkg.com',
		'https://cdnjs.cloudflare.com',
		'https://cdn.tailwindcss.com',
	);

	public const CDN_FONTS = array(
		'https://fonts.gstatic.com',
		'https://cdn.jsdelivr.net',
		'https://unpkg.com',
		'https://cdnjs.cloudflare.com',
	);

	public const CDN_CONNECT = array(
		'https://cdn.jsdelivr.net',
		'https://unpkg.com',
		'https://cdnjs.cloudflare.com',
		'https://fonts.googleapis.com',
		'https://fonts.gstatic.com',
		'https://esm.sh',
	);

	/**
	 * Возвращает заголовок CSP для песочницы.
	 */
	public static function csp_header(): string {
		$scripts = implode( ' ', self::CDN_SCRIPTS );
		$styles  = implode( ' ', self::CDN_STYLES );
		$fonts   = implode( ' ', self::CDN_FONTS );
		$connect = implode( ' ', self::CDN_CONNECT );

		return implode(
			'; ',
			array(
				'sandbox allow-scripts allow-forms allow-modals allow-downloads',
				"default-src 'none'",
				"script-src 'unsafe-inline' 'unsafe-eval' blob: $scripts",
				"style-src 'unsafe-inline' blob: $styles",
				"font-src data: blob: $fonts",
				'img-src data: blob: https:',
				'media-src data: blob: https:',
				"connect-src $connect",
				'worker-src blob:',
				"frame-ancestors 'self'",
				"base-uri 'none'",
				"object-src 'none'",
			)
		);
	}

	/**
	 * Перехватывает /office-sandbox/{project_id}/{page_key}/ и отдаёт HTML в изолированной песочнице.
	 */
	public static function maybe_serve(): void {
		$path = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_parse_url( sanitize_url( wp_unslash( $_SERVER['REQUEST_URI'] ) ), PHP_URL_PATH ) : '';
		if ( ! preg_match( '~^/office-sandbox/(\d+)/([a-z][a-z0-9-]{1,39})/?\z~', $path, $m ) ) {
			return;
		}
		if ( ! is_user_logged_in() || ! office_can_manage( get_current_user_id() ) ) {
			self::not_found();
		}
		$project_id = (int) $m[1];
		$page_key   = (string) $m[2];
		if ( 'html' !== Tools::type_of( $page_key ) ) {
			self::not_found();
		}
		$inst = Tools::instance( $project_id, $page_key );
		if ( ! $inst ) {
			self::not_found();
		}
		$vals    = Tools::values( $inst )['values'];
		$html    = (string) ( $vals['page.html'] ?? '' );
		$persist = '1' === ( $vals['cfg.persist'] ?? '0' );
		$token   = isset( $_GET['t'] ) ? preg_replace( '/[^a-zA-Z0-9_-]/', '', (string) wp_unslash( $_GET['t'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- доступ проверен через сессию office_manage, токен связывает postMessage с родителем.
		$token   = substr( (string) $token, 0, 64 );

		status_header( 200 );
		header( 'Content-Type: text/html; charset=utf-8' );
		header( 'Cache-Control: no-store, private' );
		header( 'Referrer-Policy: no-referrer' );
		header( 'X-Content-Type-Options: nosniff' );
		header( 'X-Robots-Tag: noindex, nofollow' );
		header( 'Content-Security-Policy: ' . self::csp_header() );

		if ( '' === trim( $html ) ) {
			echo '<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px/1.5 system-ui,sans-serif;color:#667085;background:transparent}</style></head><body><p>Код страницы пока не добавлен.</p></body></html>';
			exit;
		}

		echo self::inject_bridge( $html, $persist, $token ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- намеренный вывод пользовательского HTML внутри изолированной песочницы с CSP sandbox.
		exit;
	}

	/**
	 * Встраивает мост window.officeState (postMessage) в начало HTML документа.
	 *
	 * @param string $html    Исходный HTML.
	 * @param bool   $persist Включено ли сохранение состояния в БД.
	 * @param string $token   Токен текущей сессии фрейма.
	 */
	public static function inject_bridge( string $html, bool $persist, string $token ): string {
		$cfg    = wp_json_encode(
			array(
				'persist' => $persist,
				'token'   => $token,
			),
			JSON_HEX_TAG | JSON_HEX_AMP
		);
		$bridge = '<script>(function(){'
			. 'var C=' . $cfg . ',seq=0,pending={},subs=[];'
			. 'function call(type,payload){return new Promise(function(resolve,reject){'
			. 'var id=++seq;pending[id]={resolve:resolve,reject:reject};'
			. 'window.parent.postMessage({channel:"office-sandbox",token:C.token,id:id,type:type,payload:payload},"*");'
			. '});}'
			. 'window.addEventListener("message",function(e){'
			. 'var d=e.data;if(!d||d.channel!=="office-sandbox"||d.token!==C.token)return;'
			. 'if(d.type==="state:push"){subs.forEach(function(fn){try{fn(d.payload);}catch(_){}});return;}'
			. 'var p=pending[d.id];if(!p)return;delete pending[d.id];'
			. 'if(d.ok)p.resolve(d.payload);else p.reject(new Error(d.error||"Ошибка сохранения состояния"));'
			. '});'
			. 'window.officeState={'
			. 'enabled:C.persist,'
			. 'load:function(){return call("state:load",null);},'
			. 'save:function(data){if(!C.persist)return Promise.reject(new Error("Сохранение состояния в БД выключено для этой вкладки."));return call("state:save",data);},'
			. 'clear:function(){if(!C.persist)return Promise.reject(new Error("Сохранение состояния в БД выключено для этой вкладки."));return call("state:clear",null);},'
			. 'onChange:function(fn){if(typeof fn==="function")subs.push(fn);return function(){subs=subs.filter(function(x){return x!==fn;});};}'
			. '};'
			. '})();</script>';

		if ( preg_match( '~<head\b[^>]*>~i', $html ) ) {
			return (string) preg_replace( '~(<head\b[^>]*>)~i', '$1' . $bridge, $html, 1 );
		}
		if ( preg_match( '~<html\b[^>]*>~i', $html ) ) {
			return (string) preg_replace( '~(<html\b[^>]*>)~i', '$1<head>' . $bridge . '</head>', $html, 1 );
		}
		return '<!doctype html><html><head><meta charset="utf-8">' . $bridge . '</head><body>' . $html . '</body></html>';
	}

	private static function not_found(): void {
		status_header( 404 );
		header( 'Content-Type: text/plain; charset=utf-8' );
		echo 'Not found';
		exit;
	}
}
